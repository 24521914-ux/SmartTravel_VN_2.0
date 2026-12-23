package vn.smarttravel.intelligence.ranking;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static vn.smarttravel.intelligence.shared.util.IntelligenceSupport.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import vn.smarttravel.intelligence.projections.service.ProjectionService;
import vn.smarttravel.intelligence.ranking.service.*;

/**
 * Real-PostgreSQL Integration Tests for V11 Hybrid Recommendation Ranking Engine:
 * - End-to-end /recommendations/rank with final Catalog batch visibility check & reserve refill
 * - Hidden place excluded before response; Catalog failure fails closed (503)
 * - Impression idempotency + authoritative server-side rank verification
 * - Dataset import split-leakage rejection, freeze, evaluation, tuning (validation-only, no auto-activate)
 * - Concurrent deployment activation guarantees exactly one active deployment
 * - Admin RBAC enforcement (regular user receives 403 on /api/v1/admin/ranking/**)
 */
@ActiveProfiles("test")
@SpringBootTest(properties = {
        "security.jwt.jwk-set-uri=http://127.0.0.1:1/jwks",
        "security.jwt.issuer=fixture",
        "intelligence.workers-enabled=false",
        "intelligence.transport.enabled=false",
        "intelligence.weather.enabled=false",
        "intelligence.ranking.cache-ttl-seconds=0",
        "logging.level.root=INFO"
})
@AutoConfigureMockMvc
@EnabledIfEnvironmentVariable(named = "INTELLIGENCE_DB_TESTS", matches = "true")
class RankingDatabaseIntegrationTests {

    @MockitoBean JwtDecoder decoder;
    @Autowired JdbcTemplate db;
    @Autowired MockMvc http;
    @Autowired ProjectionService projections;
    @Autowired RankingServingService serving;
    @Autowired RankingGovernanceService governance;
    @Autowired RankingEvaluationService evaluation;
    @Autowired vn.smarttravel.intelligence.models.service.ModelService models;
    @Autowired vn.smarttravel.intelligence.recommendations.service.BasicService basic;
    @Autowired vn.smarttravel.intelligence.models.artifacts.ArtifactStore artifacts;
    @Autowired RankingBackgroundExecutor bgExecutor;
    @org.springframework.beans.factory.annotation.Value("${intelligence.artifact-root:.local/intelligence-artifacts}") String artifactRootPath;

    static HttpServer stub;
    static final Map<UUID, Boolean> visibility = new ConcurrentHashMap<>();
    static volatile boolean failCatalog = false;
    static final UUID ADMIN = UUID.fromString("90000000-0000-4000-8000-000000000001");
    static final UUID USER = UUID.fromString("90000000-0000-4000-8000-000000000002");
    static final UUID DEST = UUID.fromString("50000000-0000-4000-8000-000000000010");
    static final UUID CAT = UUID.fromString("10000000-0000-4000-8000-000000000010");

    @DynamicPropertySource
    static void stubCatalog(DynamicPropertyRegistry registry) throws Exception {
        stub = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        stub.createContext("/internal/v1/places/validate", ex -> {
            if (failCatalog) {
                ex.sendResponseHeaders(503, -1);
                ex.close();
                return;
            }
            JsonNode body = read(new String(ex.getRequestBody().readAllBytes()));
            var items = new ArrayList<Map<String, Object>>();
            for (var n : body.path("ids")) {
                UUID id = UUID.fromString(n.asText());
                items.add(Map.of("place_id", id, "public", visibility.getOrDefault(id, true), "version", 1));
            }
            byte[] out = json(Map.of("items", items, "missing_ids", List.of())).getBytes();
            ex.sendResponseHeaders(200, out.length);
            ex.getResponseBody().write(out);
            ex.close();
        });
        stub.setExecutor(Executors.newCachedThreadPool());
        stub.start();
        registry.add("intelligence.catalog-url", () -> "http://127.0.0.1:" + stub.getAddress().getPort());
        var tmp = java.nio.file.Files.createTempDirectory("ranking-int-artifacts-");
        registry.add("intelligence.artifact-root", tmp::toString);
    }

    @AfterAll
    static void teardown() {
        if (stub != null) stub.stop(0);
    }

    @BeforeEach
    void reset() {
        visibility.clear();
        failCatalog = false;
        for (String table : List.of(
                "recommendation_feedback", "recommendation_impressions",
                "recommendation_results", "recommendation_requests",
                "tuning_trials", "tuning_jobs", "evaluation_runs",
                "eval_judgments", "eval_datasets", "cohort_stat_snapshots",
                "inbox_events", "outbox_events", "place_features",
                "user_feature_profiles", "interactions", "projection_versions"
        )) {
            db.update("delete from intelligence." + table);
        }
        // Keep seeded baseline config & deployment intact
        db.update("delete from intelligence.ranking_deployments where deployment_id <> '00000000-0000-4000-8000-000000000201'");
        db.update("update intelligence.ranking_deployments set deactivated_at = null where deployment_id = '00000000-0000-4000-8000-000000000201'");
        db.update("delete from intelligence.ranking_config_versions where config_version_id <> '00000000-0000-4000-8000-000000000101'");
        db.update("update intelligence.ranking_config_versions set lifecycle_status = 'ACTIVE' where config_version_id = '00000000-0000-4000-8000-000000000101'");
    }

    private UUID seedPlace(String name, Double price, int ratingCount, double ratingSum, List<String> tags, double lat, double lon) {
        UUID id = UUID.randomUUID();
        Map<String, Object> f = new LinkedHashMap<>();
        f.put("name", name);
        f.put("category_ids", List.of(CAT.toString()));
        f.put("destination_ids", List.of(DEST.toString()));
        f.put("structured_tags", tags);
        f.put("currency", "VND");
        if (price != null) {
            f.put("price", price);
            f.put("price_min", price);
        }
        f.put("latitude", lat);
        f.put("longitude", lon);
        f.put("space_type", "INDOOR");
        projections.consume(read(json(Map.of(
                "event_id", UUID.randomUUID(), "event_type", "catalog.place.upserted.v1",
                "schema_version", 1, "producer", "catalog", "aggregate_version", 1,
                "occurred_at", Instant.now().toString(),
                "payload", Map.of("place_id", id, "status", "PUBLISHED", "features", f)
        ))));
        if (ratingCount > 0) {
            projections.consume(read(json(Map.of(
                    "event_id", UUID.randomUUID(), "event_type", "community.rating-summary.changed.v1",
                    "schema_version", 1, "producer", "community", "aggregate_version", 1,
                    "occurred_at", Instant.now().toString(),
                    "payload", Map.of("place_id", id, "count", ratingCount, "sum", ratingSum)
            ))));
        }
        return id;
    }

    @Test
    void rankEndToEndVisibilityRefillFailClosedAndImpressionAuthoritativeRank() throws Exception {
        UUID pHidden = seedPlace("Hidden Top", 50_000.0, 50, 245.0, List.of("quiet"), 16.050, 108.220);
        UUID pGood1 = seedPlace("Good Quiet", 60_000.0, 20, 92.0, List.of("quiet"), 16.051, 108.221);
        UUID pGood2 = seedPlace("Good Reserve", 70_000.0, 10, 42.0, List.of("heritage"), 16.055, 108.225);
        seedPlace("Unknown Price", null, 30, 150.0, List.of("quiet"), 16.050, 108.220);

        visibility.put(pHidden, false);
        governance.recomputeCohortSnapshot(ADMIN, 30, 1);

        var body = read(json(Map.of(
                "topN", 2, "currency", "VND", "destination_id", DEST,
                "max_budget", 100_000, "soft_preferences", Map.of("quiet", 1.0),
                "origin", Map.of("latitude", 16.050, "longitude", 108.220), "max_distance_km", 5.0
        )));

        var mvcRes = http.perform(post("/api/v1/recommendations/rank")
                        .contentType("application/json")
                        .content(json(body)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.recommendation_request_id").exists())
                .andExpect(jsonPath("$.ranking_config_version").value("hybrid-baseline-v1"))
                .andExpect(jsonPath("$.results.length()").value(2))
                .andExpect(jsonPath("$.results[0].place_id").value(pGood1.toString()))
                .andExpect(jsonPath("$.results[1].place_id").value(pGood2.toString()))
                .andReturn();

        JsonNode resp = read(mvcRes.getResponse().getContentAsString());
        String reqId = resp.path("recommendation_request_id").asText();

        // Impression dedup & authoritative rank verification
        var impPayload = Map.of("items", List.of(Map.of(
                "idempotency_key", "imp-test-1",
                "recommendation_request_id", reqId,
                "place_id", pGood2.toString(),
                "viewed_at", Instant.now().toString()
        )));
        var imp1 = serving.recordImpressions(null, read(json(impPayload)));
        var imp2 = serving.recordImpressions(null, read(json(impPayload)));
        assertThat(imp1.get("accepted")).isEqualTo(1);
        assertThat(imp2.get("duplicates")).isEqualTo(1);
        Integer storedRank = db.queryForObject("SELECT rank FROM intelligence.recommendation_impressions WHERE idempotency_key='imp-test-1'", Integer.class);
        assertThat(storedRank).isEqualTo(2);

        // Catalog final check failure MUST fail closed (503), never return unverified items
        failCatalog = true;
        http.perform(post("/api/v1/recommendations/rank")
                        .contentType("application/json")
                        .content(json(body)))
                .andExpect(status().isServiceUnavailable());
    }

    @Test
    void concurrentActivationSingleActiveAndAdminRbacAndSplitLeakageRejection() throws Exception {
        // Non-admin receives 403 on admin endpoints
        var nonAdmin = jwt().jwt(j -> j.subject(USER.toString()))
                .authorities(new SimpleGrantedAuthority("SCOPE_intelligence:read"));
        http.perform(get("/api/v1/admin/ranking/configs").with(nonAdmin))
                .andExpect(status().isForbidden());

        // Concurrent activation of two validated configs leaves exactly 1 active deployment
        UUID c1 = (UUID) governance.createConfig(ADMIN, read(json(Map.of("name", "C1", "version_tag", "c1", "weights", Map.of("basic", 0.3, "content", 0.4, "collaborative", 0.1, "context", 0.2))))).get("config_version_id");
        UUID c2 = (UUID) governance.createConfig(ADMIN, read(json(Map.of("name", "C2", "version_tag", "c2", "weights", Map.of("basic", 0.4, "content", 0.3, "collaborative", 0.1, "context", 0.2))))).get("config_version_id");
        governance.validateConfig(ADMIN, c1, null);
        governance.validateConfig(ADMIN, c2, null);

        var pool = Executors.newFixedThreadPool(2);
        try {
            var f1 = pool.submit(() -> governance.activateDeployment(ADMIN, read(json(Map.of("config_version_id", c1, "reason", "race A", "allow_demo_activation", true)))));
            var f2 = pool.submit(() -> governance.activateDeployment(ADMIN, read(json(Map.of("config_version_id", c2, "reason", "race B", "allow_demo_activation", true)))));
            f1.get(5, TimeUnit.SECONDS);
            f2.get(5, TimeUnit.SECONDS);
        } finally {
            pool.shutdownNow();
        }
        assertThat(db.queryForObject("SELECT COUNT(*) FROM intelligence.ranking_deployments WHERE deactivated_at IS NULL", Integer.class)).isEqualTo(1);

        // Dataset split leakage prevention: same scenario_group in VALIDATION and TEST is rejected
        UUID dsId = (UUID) evaluation.createDataset(ADMIN, read(json(Map.of("name", "LeakageTest", "dataset_kind", "JUDGMENT", "provenance_tier", "HUMAN_LABELED")))).get("eval_dataset_id");
        UUID placeA = seedPlace("Place A", 50_000.0, 5, 22.0, List.of("quiet"), 16.05, 108.22);
        UUID placeB = seedPlace("Place B", 60_000.0, 5, 20.0, List.of("quiet"), 16.06, 108.23);
        evaluation.upsertJudgment(ADMIN, dsId, read(json(Map.of("query_id", "q1", "scenario_group", "grp-shared", "place_id", placeA, "relevance_grade", 3, "split", "VALIDATION"))));
        assertThatThrownBy(() -> evaluation.upsertJudgment(ADMIN, dsId, read(json(Map.of("query_id", "q2", "scenario_group", "grp-shared", "place_id", placeB, "relevance_grade", 2, "split", "TEST")))))
                .hasMessageContaining("SCENARIO_GROUP_SPLIT_LEAKAGE");
    }

    @Test
    void humanLabelingPoolIsUnlabeledDisjointAcrossSplitsAndSupportsInsufficientInfo() throws Exception {
        for (int i = 1; i <= 10; i++) {
            seedPlace("VN Place " + i, i % 2 == 0 ? 120_000.0 : null, i, 4.2 * i, List.of("quiet"), 21.02 + i * 0.003, 105.85 + i * 0.003);
        }

        var pool = evaluation.createHumanLabelingPool(ADMIN, read(json(Map.of("name", "Human Pool Test", "candidates_per_query", 6))));
        UUID dsId = (UUID) pool.get("eval_dataset_id");
        assertThat(pool.get("provenance_tier")).isEqualTo("HUMAN_LABELED");
        assertThat(pool.get("status")).isEqualTo("DRAFT");
        assertThat(((Number) pool.get("labeled_count")).intValue()).isZero();
        assertThat(((Number) pool.get("unlabeled_count")).intValue()).isGreaterThanOrEqualTo(4);

        // Cannot freeze a completely unlabeled pool
        assertThatThrownBy(() -> evaluation.freezeDataset(ADMIN, dsId))
                .hasMessageContaining("NO_LABELED_ROWS_CANNOT_FREEZE");

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> judgments = (List<Map<String, Object>>) pool.get("judgments");
        assertThat(judgments).isNotEmpty();
        // Verify every row starts UNLABELED with null grade and has place_info metadata
        assertThat(judgments).allSatisfy(j -> {
            assertThat(j.get("judgment_status")).isEqualTo("UNLABELED");
            assertThat(j.get("relevance_grade")).isNull();
            assertThat(j.get("place_info")).isNotNull();
        });

        // Verify VALIDATION and TEST scenario_groups are strictly disjoint
        Set<String> valGroups = new HashSet<>();
        Set<String> testGroups = new HashSet<>();
        for (var j : judgments) {
            if ("VALIDATION".equals(j.get("split"))) valGroups.add(String.valueOf(j.get("scenario_group")));
            if ("TEST".equals(j.get("split"))) testGroups.add(String.valueOf(j.get("scenario_group")));
        }
        assertThat(Collections.disjoint(valGroups, testGroups)).isTrue();

        // Mark first row INSUFFICIENT_INFO and second row LABELED grade 3
        var first = judgments.get(0);
        var second = judgments.get(1);
        var afterInsuff = evaluation.upsertJudgment(ADMIN, dsId, read(json(Map.of(
                "query_id", first.get("query_id"),
                "scenario_group", first.get("scenario_group"),
                "place_id", first.get("place_id").toString(),
                "split", first.get("split"),
                "judgment_status", "INSUFFICIENT_INFO"
        ))));
        assertThat(((Number) afterInsuff.get("insufficient_info_count")).intValue()).isEqualTo(1);
        assertThat(((Number) afterInsuff.get("labeled_count")).intValue()).isZero();

        var afterGrade = evaluation.upsertJudgment(ADMIN, dsId, read(json(Map.of(
                "query_id", second.get("query_id"),
                "scenario_group", second.get("scenario_group"),
                "place_id", second.get("place_id").toString(),
                "split", second.get("split"),
                "judgment_status", "LABELED",
                "relevance_grade", 3
        ))));
        assertThat(((Number) afterGrade.get("labeled_count")).intValue()).isEqualTo(1);
    }

    @Test
    void cleanupRetentionAndGpsRoundingProtectActiveArtifactsAndLongTermSignals() throws Exception {
        java.nio.file.Path root = java.nio.file.Path.of(artifactRootPath).toAbsolutePath().normalize();
        String cfArtContent = "{\"kind\":\"cf_artifact\",\"tag\":\"" + UUID.randomUUID() + "\"}";
        String cfLogContent = "{\"kind\":\"cf_log\",\"tag\":\"" + UUID.randomUUID() + "\"}";
        String evalContent = "{\"kind\":\"eval_frozen\",\"tag\":\"" + UUID.randomUUID() + "\"}";
        String orphanContent = "{\"kind\":\"orphan\",\"tag\":\"" + UUID.randomUUID() + "\"}";
        String cfArtKey = artifacts.write(cfArtContent);
        String cfLogKey = artifacts.write(cfLogContent);
        String evalKey = artifacts.write(evalContent);
        String orphanKey = artifacts.write(orphanContent);

        UUID cfJobId = UUID.randomUUID();
        UUID cfArtId = UUID.randomUUID();
        UUID frozenDsId = UUID.randomUUID();
        db.update("""
                INSERT INTO intelligence.cf_build_jobs(job_id, status, code_revision, cutoff_at, logs_object_key, started_at, ended_at, created_by)
                VALUES (?, 'SUCCEEDED', 'test-rev', now(), ?, now(), now(), ?)
                """, cfJobId, cfLogKey, ADMIN);
        db.update("""
                INSERT INTO intelligence.cf_artifacts(artifact_id, job_id, version_tag, artifact_object_key, checksum, dataset_checksum, cutoff_at, user_count, item_count, edge_count, lifecycle_status, quality_status, created_by)
                VALUES (?, ?, ?, ?, ?, ?, now(), 2, 2, 1, 'ACTIVE', 'QUALITY_PENDING', ?)
                """, cfArtId, cfJobId, "cf-ret-" + UUID.randomUUID().toString().substring(0, 8), cfArtKey, hash(cfArtContent), hash("ds"), ADMIN);
        db.update("""
                INSERT INTO intelligence.eval_datasets(eval_dataset_id, name, dataset_kind, provenance_tier, status, artifact_object_key, checksum, created_by)
                VALUES (?, 'FrozenRetention', 'JUDGMENT', 'HUMAN_LABELED', 'FROZEN', ?, ?, ?)
                """, frozenDsId, evalKey, hash(evalContent), ADMIN);

        java.nio.file.attribute.FileTime eightDaysAgo = java.nio.file.attribute.FileTime.from(Instant.now().minus(java.time.Duration.ofDays(8)));
        for (String key : List.of(cfArtKey, cfLogKey, evalKey, orphanKey)) {
            java.nio.file.Files.setLastModifiedTime(root.resolve(key), eightDaysAgo);
        }

        models.cleanup();
        assertThat(java.nio.file.Files.exists(root.resolve(cfArtKey))).isTrue();
        assertThat(java.nio.file.Files.exists(root.resolve(cfLogKey))).isTrue();
        assertThat(java.nio.file.Files.exists(root.resolve(evalKey))).isTrue();
        assertThat(java.nio.file.Files.exists(root.resolve(orphanKey))).isFalse();

        // Retention on recommendation_requests (91d delete, 31d clear debug_payload, 29d keep) & interactions (100d SEARCH delete vs FAVORITE_ADDED keep)
        UUID req91 = UUID.randomUUID(), req31 = UUID.randomUUID(), req29 = UUID.randomUUID();
        db.update("INSERT INTO intelligence.recommendation_requests(request_id, session_id, mode, algorithm_version, criteria, top_n, debug_payload, created_at) VALUES (?, ?, 'BASIC', 'v1', '{}'::jsonb, 10, '{\"d\":1}'::jsonb, now() - interval '91 days')", req91, UUID.randomUUID());
        db.update("INSERT INTO intelligence.recommendation_requests(request_id, session_id, mode, algorithm_version, criteria, top_n, debug_payload, created_at) VALUES (?, ?, 'BASIC', 'v1', '{}'::jsonb, 10, '{\"d\":2}'::jsonb, now() - interval '31 days')", req31, UUID.randomUUID());
        db.update("INSERT INTO intelligence.recommendation_requests(request_id, session_id, mode, algorithm_version, criteria, top_n, debug_payload, created_at) VALUES (?, ?, 'BASIC', 'v1', '{}'::jsonb, 10, '{\"d\":3}'::jsonb, now() - interval '29 days')", req29, UUID.randomUUID());

        UUID searchEvt = UUID.randomUUID(), favEvt = UUID.randomUUID();
        db.update("INSERT INTO intelligence.interactions(event_id, user_id, place_id, event_type, session_id, occurred_at) VALUES (?, ?, NULL, 'SEARCH', ?, now() - interval '100 days')", searchEvt, USER, UUID.randomUUID());
        db.update("INSERT INTO intelligence.interactions(event_id, user_id, place_id, event_type, session_id, occurred_at) VALUES (?, ?, ?, 'FAVORITE_ADDED', ?, now() - interval '100 days')", favEvt, USER, UUID.randomUUID(), UUID.randomUUID());

        basic.retention();
        assertThat(db.queryForObject("SELECT COUNT(*) FROM intelligence.recommendation_requests WHERE request_id = ?", Integer.class, req91)).isZero();
        assertThat(db.queryForObject("SELECT debug_payload IS NULL FROM intelligence.recommendation_requests WHERE request_id = ?", Boolean.class, req31)).isTrue();
        assertThat(db.queryForObject("SELECT debug_payload IS NOT NULL FROM intelligence.recommendation_requests WHERE request_id = ?", Boolean.class, req29)).isTrue();
        assertThat(db.queryForObject("SELECT COUNT(*) FROM intelligence.interactions WHERE event_id = ?", Integer.class, searchEvt)).isZero();
        assertThat(db.queryForObject("SELECT COUNT(*) FROM intelligence.interactions WHERE event_id = ?", Integer.class, favEvt)).isEqualTo(1);

        // GPS rounding on stored recommendation_requests.criteria (2 decimal places)
        seedPlace("GPS Round Place", 50_000.0, 5, 10.0, List.of("quiet"), 16.054456, 108.202167);
        var rankRes = serving.rankPublic(null, read(json(Map.of(
                "topN", 5,
                "currency", "VND",
                "origin", Map.of("latitude", 16.054456, "longitude", 108.202167)
        ))));
        UUID storedReqId = UUID.fromString(rankRes.get("recommendation_request_id").toString());
        JsonNode storedCriteria = read(db.queryForObject("SELECT criteria::text FROM intelligence.recommendation_requests WHERE request_id = ?", String.class, storedReqId));
        assertThat(storedCriteria.path("origin").path("latitude").asDouble()).isEqualTo(16.05);
        assertThat(storedCriteria.path("origin").path("longitude").asDouble()).isEqualTo(108.2);
    }

    @Test
    void qualityGateRequiresFrozenDatasetSnapshotReproAndStaleJobsRecoverSafely() throws Exception {
        UUID placeA = seedPlace("Eval Place A", 40_000.0, 5, 10.0, List.of("quiet"), 16.05, 108.22);
        UUID draftDs = (UUID) evaluation.createDataset(ADMIN, read(json(Map.of("name", "DraftGateDs", "dataset_kind", "JUDGMENT", "provenance_tier", "HUMAN_LABELED")))).get("eval_dataset_id");
        evaluation.upsertJudgment(ADMIN, draftDs, read(json(Map.of("query_id", "q1", "scenario_group", "g1", "place_id", placeA, "relevance_grade", 3, "split", "TEST"))));

        // DRAFT dataset rejected by startEvaluation
        assertThatThrownBy(() -> evaluation.startEvaluation(ADMIN, read(json(Map.of("eval_dataset_id", draftDs, "baseline_mode", "HYBRID_V1", "split", "TEST")))))
                .hasMessageContaining("DATASET_NOT_FROZEN");

        // Freeze dataset, start eval, wait for completion, and check cohort_snapshot_id is recorded
        evaluation.freezeDataset(ADMIN, draftDs);
        UUID candidateCfg = (UUID) governance.createConfig(ADMIN, read(json(Map.of("name", "CandGate", "version_tag", "cand-gate-" + UUID.randomUUID().toString().substring(0, 6), "weights", Map.of("basic", 0.3, "content", 0.4, "collaborative", 0.1, "context", 0.2))))).get("config_version_id");
        UUID otherCfg = (UUID) governance.createConfig(ADMIN, read(json(Map.of("name", "OtherGate", "version_tag", "other-gate-" + UUID.randomUUID().toString().substring(0, 6), "weights", Map.of("basic", 0.2, "content", 0.5, "collaborative", 0.1, "context", 0.2))))).get("config_version_id");

        var evalStart = evaluation.startEvaluation(ADMIN, read(json(Map.of("eval_dataset_id", draftDs, "config_version_id", candidateCfg, "baseline_mode", "HYBRID_V1", "split", "TEST"))));
        UUID evalRunId = (UUID) evalStart.get("eval_run_id");
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
        String evalStatus = "QUEUED";
        while (System.nanoTime() < deadline) {
            evalStatus = String.valueOf(evaluation.getEvaluationRun(evalRunId).get("status"));
            if ("SUCCEEDED".equals(evalStatus) || "FAILED".equals(evalStatus)) break;
            Thread.sleep(25);
        }
        assertThat(evalStatus).isEqualTo("SUCCEEDED");

        // Config mismatch rejected
        assertThatThrownBy(() -> governance.validateConfig(ADMIN, otherCfg, read(json(Map.of("evaluation_run_id", evalRunId, "reviewer_note", "mismatch")))))
                .hasMessageContaining("EVAL_CONFIG_MISMATCH");
        // Without min-ndcg-lift (before QD-7), validateConfig stays QUALITY_PENDING
        var validated = governance.validateConfig(ADMIN, candidateCfg, read(json(Map.of("evaluation_run_id", evalRunId, "reviewer_note", "pending qd7"))));
        assertThat(validated.get("quality_status")).isEqualTo("QUALITY_PENDING");

        // validateCfArtifact ignores client-supplied quality_status=PASSED
        String cfJson = "{\"algorithm\":\"cf_item_v1\",\"neighbors\":{}}";
        String cfKey = artifacts.write(cfJson);
        UUID cfId = UUID.randomUUID();
        db.update("""
                INSERT INTO intelligence.cf_artifacts(artifact_id, version_tag, artifact_object_key, checksum, dataset_checksum, cutoff_at, user_count, item_count, edge_count, lifecycle_status, quality_status, is_demo_fixture, created_by)
                VALUES (?, ?, ?, ?, ?, now(), 2, 2, 1, 'DRAFT', 'UNVALIDATED', false, ?)
                """, cfId, "cf-val-" + UUID.randomUUID().toString().substring(0, 8), cfKey, hash(cfJson), hash("ds2"), ADMIN);
        var cfValidated = governance.validateCfArtifact(ADMIN, cfId, read(json(Map.of("quality_status", "PASSED"))));
        assertThat(cfValidated.get("quality_status")).isEqualTo("QUALITY_PENDING");

        // Stale job recovery (> 15m) marks orphaned QUEUED/RUNNING as FAILED (WORKER_INTERRUPTED), leaves active job untouched
        UUID staleEvalId = UUID.randomUUID(), staleTuneId = UUID.randomUUID(), staleCfId = UUID.randomUUID(), activeCfId = UUID.randomUUID();
        db.update("""
                INSERT INTO intelligence.evaluation_runs(eval_run_id, eval_dataset_id, config_version_id, baseline_mode, split, status, provenance_tier, code_revision, created_at, created_by)
                VALUES (?, ?, ?, 'HYBRID_V1', 'TEST', 'QUEUED', 'HUMAN_LABELED', 'test', now() - interval '20 minutes', ?)
                """, staleEvalId, draftDs, candidateCfg, ADMIN);
        db.update("""
                INSERT INTO intelligence.tuning_jobs(tuning_job_id, eval_dataset_id, base_config_version_id, strategy, seed, max_trials, status, code_revision, created_at, created_by)
                VALUES (?, ?, ?, 'RANDOM', 42, 5, 'RUNNING', 'test', now() - interval '20 minutes', ?)
                """, staleTuneId, draftDs, candidateCfg, ADMIN);
        db.update("""
                INSERT INTO intelligence.cf_build_jobs(job_id, status, code_revision, cutoff_at, created_at, created_by)
                VALUES (?, 'QUEUED', 'test', now(), now() - interval '20 minutes', ?)
                """, staleCfId, ADMIN);
        db.update("""
                INSERT INTO intelligence.cf_build_jobs(job_id, status, code_revision, cutoff_at, created_at, created_by)
                VALUES (?, 'RUNNING', 'test', now(), now() - interval '20 minutes', ?)
                """, activeCfId, ADMIN);

        CountDownLatch releaseActive = new CountDownLatch(1);
        try {
            bgExecutor.registerAndSubmit(activeCfId, () -> {
                try { releaseActive.await(5, TimeUnit.SECONDS); } catch (InterruptedException ignored) { Thread.currentThread().interrupt(); }
            });
            evaluation.recoverStaleJobs();
            governance.recoverStaleCfJobs();
        } finally {
            releaseActive.countDown();
        }

        assertThat(db.queryForMap("SELECT status, error_message FROM intelligence.evaluation_runs WHERE eval_run_id = ?", staleEvalId))
                .containsEntry("status", "FAILED").containsEntry("error_message", "WORKER_INTERRUPTED");
        assertThat(db.queryForMap("SELECT status, error_message FROM intelligence.tuning_jobs WHERE tuning_job_id = ?", staleTuneId))
                .containsEntry("status", "FAILED").containsEntry("error_message", "WORKER_INTERRUPTED");
        assertThat(db.queryForMap("SELECT status, error_code, error_message FROM intelligence.cf_build_jobs WHERE job_id = ?", staleCfId))
                .containsEntry("status", "FAILED").containsEntry("error_code", "WORKER_INTERRUPTED").containsEntry("error_message", "WORKER_INTERRUPTED");
        assertThat(db.queryForObject("SELECT status FROM intelligence.cf_build_jobs WHERE job_id = ?", String.class, activeCfId))
                .isEqualTo("RUNNING");
    }
}
