package vn.smarttravel.trip.itinerary.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.web.server.ResponseStatusException;
import java.net.InetSocketAddress;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import static org.assertj.core.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static vn.smarttravel.trip.shared.web.ApiValues.*;

@org.springframework.test.context.ActiveProfiles("test")
@SpringBootTest(properties={"logging.level.org.springframework=INFO","trip.travel-worker.enabled=false"})
@AutoConfigureMockMvc
@EnabledIfEnvironmentVariable(named="DOMAIN_DB_TESTS",matches="true")
class TripDatabaseTests {
    static final ObjectMapper JSON=new ObjectMapper();
    static final UUID USER=UUID.fromString("00000000-0000-4000-8000-000000000001"),OTHER=UUID.randomUUID(),PLACE=UUID.fromString("10000000-0000-4000-8000-000000000001"),PLACE2=UUID.fromString("10000000-0000-4000-8000-000000000002"),PLACE3=UUID.fromString("10000000-0000-4000-8000-000000000003"),MISSING_PLACE=UUID.fromString("10000000-0000-4000-8000-000000000099"),DEST=UUID.fromString("20000000-0000-4000-8000-000000000001");
    static final Map<String,Object> CATALOG_SNAPSHOT=catalogSnapshotFixture();
    static final HttpServer stub=start();
    static volatile boolean catalogDown,routingDown,matrixDown;
    static volatile long catalogVersion=1;
    static volatile Integer catalogPrice=10000;
    static volatile String catalogCurrency="VND";
    static volatile long routingDelayMillis;
    static volatile double catalogLatitude=10.76;
    static volatile Object routeGeometry;
    static volatile Set<UUID> missingCatalogPlaces=Set.of();
    static volatile Map<UUID,String> statusByPlace=Map.of();
    static volatile List<List<Map<String,Object>>> customMatrixRows;
    static final java.util.concurrent.atomic.AtomicInteger routingCalls=new java.util.concurrent.atomic.AtomicInteger();
    static final java.util.concurrent.atomic.AtomicInteger matrixCalls=new java.util.concurrent.atomic.AtomicInteger();
    @Autowired TripService service;
    @Autowired DayTravelService travel;
    @Autowired vn.smarttravel.trip.itinerary.repository.LocalFixturesRepository fixtures;
    @Autowired DayTravelWorker worker;
    @Autowired vn.smarttravel.trip.itinerary.repository.TripStore store;
    @Autowired vn.smarttravel.trip.itinerary.client.RoutingAdapter routingAdapter;
    @Autowired TripEvents events;
    @Autowired JdbcTemplate db;
    @Autowired MockMvc mvc;
    @Autowired org.springframework.transaction.PlatformTransactionManager transactions;
    static HttpServer start(){try{var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);server.createContext("/",exchange->{try{String path=exchange.getRequestURI().getPath();Object response;int status=200;if(path.equals("/route")){routingCalls.incrementAndGet();if(routingDelayMillis>0)try{Thread.sleep(routingDelayMillis);}catch(InterruptedException error){Thread.currentThread().interrupt();}status=routingDown?429:200;response=map("distance_m",1500,"duration_seconds",300,"geometry",routeGeometry);}else if(path.equals("/matrix")){matrixCalls.incrementAndGet();if(matrixDown){status=503;response=map("message","matrix down");}else if(customMatrixRows!=null){response=map("sources_to_targets",customMatrixRows);}else{var request=JSON.readTree(exchange.getRequestBody());int sCount=request.path("sources").size(),tCount=request.path("targets").size();List<List<Map<String,Object>>> rows=new ArrayList<>();for(int i=0;i<sCount;i++){List<Map<String,Object>> row=new ArrayList<>();for(int j=0;j<tCount;j++){row.add(map("distance",i==j?0:1000*(i+1)+j*200,"time",i==j?0:180*(i+1)+j*60));}rows.add(row);}response=map("sources_to_targets",rows);}}else if(path.contains("destinations")){status=catalogDown?503:200;response=map("items",List.of(map("destination_id",DEST.toString(),"name","Licensed synthetic destination","status","ACTIVE","version",1)),"next_cursor",null);}else {status=catalogDown?503:200;var request=JSON.readTree(exchange.getRequestBody());var items=new ArrayList<Map<String,Object>>();var missing=new ArrayList<String>();for(var idNode:request.path("ids")){var id=UUID.fromString(idNode.asText());if(missingCatalogPlaces.contains(id)){missing.add(id.toString());continue;}var snap=snapshot(id);if(statusByPlace.containsKey(id))snap.put("status",statusByPlace.get(id));items.add(snap);}response=map("items",items,"missing_ids",missing);}byte[] bytes=JSON.writeValueAsBytes(response);exchange.getResponseHeaders().set("Content-Type","application/json");exchange.sendResponseHeaders(status,bytes.length);exchange.getResponseBody().write(bytes);}finally{exchange.close();}});server.start();return server;}catch(Exception e){throw new ExceptionInInitializerError(e);}}
    @SuppressWarnings("unchecked")
    static Map<String,Object> catalogSnapshotFixture(){
        try {
            var fixture=JSON.readTree(Files.readString(Path.of("../../contracts/fixtures/catalog.http.json")))
                    .path("placeSnapshot").path("response").path("items").get(0);
            return JSON.convertValue(fixture,Map.class);
        } catch(Exception error){throw new IllegalStateException("Cannot load canonical Catalog snapshot fixture",error);}
    }
    static Map<String,Object> snapshot(UUID place){
        var value=new LinkedHashMap<>(CATALOG_SNAPSHOT);
        value.putAll(map("place_id",place.toString(),"name","Synthetic licensed place","status","PUBLISHED","version",catalogVersion,"latitude",catalogLatitude,"longitude",place.equals(PLACE)?106.66:106.68,"category_ids",List.of(DEST.toString()),"tag_ids",List.of(),"amenity_ids",List.of(),"geographic_unit_id",DEST.toString(),"destination_ids",List.of(DEST.toString()),"price",catalogPrice,"currency",catalogCurrency,"opening_hours",List.of(),"media_keys",List.of(),"source_version",catalogVersion));
        return value;
    }
    @DynamicPropertySource static void properties(DynamicPropertyRegistry r){String url="http://127.0.0.1:"+stub.getAddress().getPort();r.add("trip.catalog.base-url",()->url);r.add("trip.routing.url",()->url+"/route");r.add("trip.routing.matrix-url",()->url+"/matrix");r.add("security.jwt.jwk-set-uri",()->url+"/jwks");r.add("security.jwt.issuer",()->"test");r.add("trip.transport.enabled",()->"false");}
    private void clearAuditFixture(){var config=new org.springframework.jdbc.datasource.DriverManagerDataSource(System.getenv("DB_URL"),System.getenv("DB_MIGRATION_USER"),System.getenv("DB_MIGRATION_PASSWORD"));new org.springframework.jdbc.core.JdbcTemplate(config).update("DELETE FROM trip.audit_logs");}
    @BeforeEach void reset(){clearAuditFixture();catalogDown=routingDown=matrixDown=false;catalogVersion=1;catalogPrice=10000;catalogCurrency="VND";routingDelayMillis=0;catalogLatitude=10.76;routeGeometry=null;missingCatalogPlaces=Set.of();statusByPlace=Map.of();customMatrixRows=null;routingCalls.set(0);matrixCalls.set(0);db.update("DELETE FROM trip.trips");for(String table:List.of("outbox_events","inbox_events","idempotency_records","route_estimates","routing_daily_quota","user_tombstones","user_status","destination_status"))db.update("DELETE FROM trip."+table);}
    Map<String,Object> body(){return map("name","Fixture itinerary","start_date","2026-10-01","end_date","2026-10-05","timezone","Asia/Ho_Chi_Minh","currency","VND","budget",50000);}
    long version(UUID trip){return ((Number)service.get(trip,USER).get("version")).longValue();}
    String match(UUID trip){return "\""+version(trip)+"\"";}
    UUID create(){return id(service.create(USER,body()).get("trip_id"));}
    @SuppressWarnings("unchecked") UUID day(UUID trip){
        var rows=(List<Map<String,Object>>)service.days(trip,USER,null).get("items");
        return rows.stream().filter(r->"2026-10-02".equals(r.get("date"))).map(r->id(r.get("day_id"))).findFirst().orElseThrow();
    }
    Map<String,Object> item(UUID place){return map("place_id",place.toString(),"note","Fixture visit","duration_minutes",45,"locked",false,"recommendation_request_id",null);}
    UUID add(UUID trip,UUID day,UUID place){return id(service.addItem(trip,USER,day,match(trip),UUID.randomUUID().toString(),item(place)).get("item_id"));}

    @SuppressWarnings("unchecked") List<Map<String,Object>> legs(UUID trip,UUID day){return (List<Map<String,Object>>)travel.list(trip,USER,day).get("items");}
    @Test void automaticAdjacencyTracksAddReorderDeleteWithoutCreatingLegacyTransfers(){
        UUID trip=create(),day=day(trip),a=add(trip,day,PLACE),b=add(trip,day,PLACE2),c=add(trip,day,PLACE);
        var before=legs(trip,day);assertThat(before).hasSize(2);
        assertThat(before.getFirst()).containsEntry("from_item_id",a).containsEntry("to_item_id",b).containsEntry("status","PENDING");
        UUID ab=id(before.getFirst().get("leg_id"));
        travel.mode(trip,USER,day,ab,match(trip),map("mode","WALK"));
        UUID d=add(trip,day,PLACE2);
        assertThat(legs(trip,day).getFirst()).containsEntry("leg_id",ab).containsEntry("mode","WALK");
        service.order(trip,USER,day,match(trip),List.of(a,b,d,c));
        assertThat(legs(trip,day)).hasSize(3);
        assertThat(legs(trip,day).getFirst()).containsEntry("leg_id",ab).containsEntry("mode","WALK");
        assertThat(legs(trip,day).get(1)).containsEntry("from_item_id",b).containsEntry("to_item_id",d);
        service.deleteItem(trip,USER,day,b,match(trip));
        assertThat(legs(trip,day)).hasSize(2);
        assertThat(legs(trip,day).getFirst()).containsEntry("from_item_id",a).containsEntry("to_item_id",d);
        assertThat(db.queryForObject("SELECT count(*) FROM trip.transfer_items",Long.class)).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM trip.day_travel_legs WHERE from_item_id=? OR to_item_id=?",Long.class,b,b)).isZero();
    }
    @Test void dayLegModePersistsSelfManagedAndUsesOwnershipAndVersionChecks(){
        UUID trip=create(),day=day(trip);add(trip,day,PLACE);add(trip,day,PLACE2);
        UUID leg=id(legs(trip,day).getFirst().get("leg_id"));String old=match(trip);
        travel.mode(trip,USER,day,leg,old,map("mode","SELF_MANAGED"));
        assertThat(legs(trip,day).getFirst()).containsEntry("mode","SELF_MANAGED").containsEntry("status","SELF_MANAGED").containsEntry("distance_m",null).containsEntry("duration_seconds",null);
        assertThat(worker.processOne()).isFalse();assertThat(routingCalls.get()).isZero();
        assertThatThrownBy(()->travel.mode(trip,USER,day,leg,old,map("mode","WALK"))).hasMessageContaining("VERSION_CONFLICT");
        assertThatThrownBy(()->travel.list(trip,OTHER,day)).hasMessageContaining("NOT_FOUND");
        assertThatThrownBy(()->travel.mode(trip,USER,day,leg,match(trip),map("mode","FLIGHT"))).hasMessageContaining("INVALID_MODE");
    }
    @Test void routeWorkerPersistsRealGeometryWithoutChangingItineraryVersionAndFallbackHasNoDuration(){
        UUID trip=create(),day=day(trip);add(trip,day,PLACE);add(trip,day,PLACE2);
        long version=version(trip);
        routeGeometry=map("type","LineString","coordinates",List.of(List.of(106.66,10.76),List.of(106.68,10.76)));
        assertThat(worker.processOne()).isTrue();
        var leg=legs(trip,day).getFirst();
        assertThat(leg).containsEntry("status","READY").containsEntry("distance_m",1500).containsEntry("duration_seconds",300).containsEntry("geometry",routeGeometry);
        assertThat(version(trip)).isEqualTo(version);
        routingDown=true;travel.mode(trip,USER,day,id(leg.get("leg_id")),match(trip),map("mode","WALK"));
        assertThat(worker.processOne()).isTrue();
        assertThat(legs(trip,day).getFirst()).containsEntry("status","FALLBACK").containsEntry("fallback",true).containsEntry("duration_seconds",null).containsEntry("geometry",null);
    }
    @Test void routingInFlightDoesNotBlockEditsAndCannotOverwriteNewMode()throws Exception{
        UUID trip=create(),day=day(trip);add(trip,day,PLACE);add(trip,day,PLACE2);UUID leg=id(legs(trip,day).getFirst().get("leg_id"));
        routingDelayMillis=1500;var executor=Executors.newSingleThreadExecutor();
        try {
            var calculating=executor.submit(worker::processOne);
            long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);
            while(routingCalls.get()==0&&System.nanoTime()<deadline)Thread.sleep(10);
            assertThat(routingCalls.get()).isGreaterThan(0);
            long start=System.nanoTime();travel.mode(trip,USER,day,leg,match(trip),map("mode","SELF_MANAGED"));
            assertThat(java.time.Duration.ofNanos(System.nanoTime()-start)).isLessThan(java.time.Duration.ofSeconds(1));
            assertThat(calculating.get(5,TimeUnit.SECONDS)).isTrue();
            assertThat(legs(trip,day).getFirst()).containsEntry("status","SELF_MANAGED").containsEntry("distance_m",null);
        } finally {executor.shutdownNow();}
    }

    @Test void freshLocalFixtureBootstrapCreatesIdempotentAutomaticEdges(){
        var transaction=new org.springframework.transaction.support.TransactionTemplate(transactions);
        UUID trip=transaction.execute(status->{UUID created=fixtures.seed();travel.synchronizeTrip(created);return created;});
        UUID day=UUID.fromString("42000000-0000-4000-8000-000000000001");
        assertThat(legs(trip,day)).hasSize(1);UUID leg=id(legs(trip,day).getFirst().get("leg_id"));
        transaction.executeWithoutResult(status->travel.synchronizeTrip(fixtures.seed()));
        assertThat(legs(trip,day)).hasSize(1);assertThat(legs(trip,day).getFirst()).containsEntry("leg_id",leg);
    }
    @Test void externalRoutingIsExplicitlyRejectedInsideDatabaseTransactions(){
        assertThatThrownBy(()->new org.springframework.transaction.support.TransactionTemplate(transactions).execute(status->routingAdapter.estimate(map("latitude",10.7,"longitude",106.6),map("latitude",10.8,"longitude",106.7),"DRIVE")))
            .isInstanceOf(org.springframework.transaction.IllegalTransactionStateException.class);
    }
    @Test void staleCalculationAfterReorderCannotResurrectObsoleteEdge()throws Exception{
        UUID trip=create(),day=day(trip),a=add(trip,day,PLACE),b=add(trip,day,PLACE2);
        UUID old=id(legs(trip,day).getFirst().get("leg_id"));routingDelayMillis=1200;
        var executor=Executors.newSingleThreadExecutor();
        try {
            var calculating=executor.submit(worker::processOne);awaitRouting();
            service.order(trip,USER,day,match(trip),List.of(b,a));calculating.get(5,TimeUnit.SECONDS);
            assertThat(legs(trip,day)).hasSize(1);
            assertThat(legs(trip,day).getFirst()).containsEntry("from_item_id",b).containsEntry("to_item_id",a).containsEntry("status","PENDING");
            assertThat(legs(trip,day).getFirst().get("leg_id")).isNotEqualTo(old);
            assertThat(db.queryForObject("SELECT count(*) FROM trip.day_travel_legs WHERE leg_id=?",Long.class,old)).isZero();
        } finally {executor.shutdownNow();}
    }
    @Test void staleCalculationAfterItemRemovalCannotCreateOrphanLeg()throws Exception{
        UUID trip=create(),day=day(trip);add(trip,day,PLACE);UUID b=add(trip,day,PLACE2);routingDelayMillis=1200;
        var executor=Executors.newSingleThreadExecutor();
        try {
            var calculating=executor.submit(worker::processOne);awaitRouting();
            service.deleteItem(trip,USER,day,b,match(trip));calculating.get(5,TimeUnit.SECONDS);
            assertThat(legs(trip,day)).isEmpty();
        } finally {executor.shutdownNow();}
    }
    void awaitRouting()throws Exception{
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);
        while(routingCalls.get()==0&&System.nanoTime()<deadline)Thread.sleep(10);
        assertThat(routingCalls.get()).isGreaterThan(0);
    }
    @Test void afterCommitTriggerProcessesPendingTravelLegPromptly() throws Exception {
        DayTravelWorker immediateWorker = new DayTravelWorker(store, routingAdapter, transactions, true);
        org.springframework.beans.factory.ObjectProvider<DayTravelWorker> provider = new org.springframework.beans.factory.ObjectProvider<>() {
            @Override public DayTravelWorker getObject(Object... args) { return immediateWorker; }
            @Override public DayTravelWorker getIfAvailable() { return immediateWorker; }
            @Override public DayTravelWorker getIfUnique() { return immediateWorker; }
            @Override public DayTravelWorker getObject() { return immediateWorker; }
        };
        DayTravelService triggeredService = new DayTravelService(store, provider);
        try {
            UUID trip = create(), day = day(trip);
            add(trip, day, PLACE);
            add(trip, day, PLACE2);
            UUID legId = id(legs(trip, day).getFirst().get("leg_id"));
            var tx = new org.springframework.transaction.support.TransactionTemplate(transactions);
            tx.executeWithoutResult(status -> triggeredService.mode(trip, USER, day, legId, match(trip), map("mode", "WALK")));
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(3);
            while (System.nanoTime() < deadline) {
                if (!"PENDING".equals(legs(trip, day).getFirst().get("status"))) break;
                Thread.sleep(25);
            }
            assertThat(legs(trip, day).getFirst().get("status")).isIn("READY", "FALLBACK");
        } finally {
            immediateWorker.shutdown();
        }
    }
    @Test void changedSnapshotCoordinatesInvalidateAffectedRoutesAndDayDeleteCascades(){
        UUID trip=create(),day=day(trip),a=add(trip,day,PLACE);add(trip,day,PLACE2);
        worker.processOne();UUID leg=id(legs(trip,day).getFirst().get("leg_id"));
        travel.mode(trip,USER,day,leg,match(trip),map("mode","BICYCLE"));worker.processOne();
        catalogVersion=2;catalogLatitude=10.8;service.refresh(trip,USER,match(trip),List.of(a));
        assertThat(legs(trip,day).getFirst()).containsEntry("leg_id",leg).containsEntry("mode","BICYCLE").containsEntry("status","PENDING").containsEntry("duration_seconds",null);
        service.deleteDay(trip,USER,day,match(trip));
        assertThat(db.queryForObject("SELECT count(*) FROM trip.day_travel_legs",Long.class)).isZero();
    }
    @Test void automaticLegHttpContractRejectsInvalidModeAndKeepsFrozenTransfersSeparate()throws Exception{
        UUID trip=create(),day=day(trip),a=add(trip,day,PLACE),b=add(trip,day,PLACE2);
        var legacy=service.transfer(trip,USER,null,match(trip),map("from_item_id",a,"to_item_id",b,"mode","DRIVE"),false);
        String path="/api/v1/trips/"+trip+"/days/"+day+"/travel-legs";
        var page=http("GET",path,null,200,null,null);
        assertThat((List<?>)page.get("items")).hasSize(1);UUID leg=id(legs(trip,day).getFirst().get("leg_id"));
        http("PATCH",path+"/"+leg,map("mode","WALK"),200,match(trip),null);
        http("PATCH",path+"/"+leg,map("mode","FLIGHT"),400,match(trip),null);
        assertThat(service.transfers(trip,USER,id(legacy.get("transfer_id")))).containsEntry("mode","DRIVE");
        assertThat(legs(trip,day).getFirst()).containsEntry("mode","WALK");
    }
    @Test void historicalStreamRequiresScopedWorkloadAndUnknownInternalRoutesAreDenied()throws Exception{
        String path="/internal/v1/interactions/snapshot";
        var scope=new org.springframework.security.core.authority.SimpleGrantedAuthority("SCOPE_trip:internal");
        mvc.perform(MockMvcRequestBuilders.get(path).with(jwt().jwt(j->j.subject(USER.toString()).claim("sid",UUID.randomUUID().toString())).authorities(scope)))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isForbidden());
        mvc.perform(MockMvcRequestBuilders.get(path).with(jwt().jwt(j->j.subject("intelligence-worker").claim("client_id","intelligence-worker")).authorities(new org.springframework.security.core.authority.SimpleGrantedAuthority("SCOPE_trip:read"))))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isForbidden());
        var workload=jwt().jwt(j->j.subject("intelligence-worker").claim("client_id","intelligence-worker")).authorities(scope);
        mvc.perform(MockMvcRequestBuilders.get(path).with(workload))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isOk());
        mvc.perform(MockMvcRequestBuilders.get("/internal/v1/unknown").with(workload))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isForbidden());
    }
    @SuppressWarnings("unchecked") Map<String,Object> http(String method,String path,Object body,int expected,String match,String key)throws Exception{
        var request=MockMvcRequestBuilders.request(org.springframework.http.HttpMethod.valueOf(method),path).with(jwt().jwt(j->j.subject(USER.toString()).claim("scope","trip:read trip:write")));
        if(body!=null)request.contentType("application/json").content(JSON.writeValueAsBytes(body));if(match!=null)request.header("If-Match",match);if(key!=null)request.header("Idempotency-Key",key);
        var response=mvc.perform(request).andReturn().getResponse();assertThat(response.getStatus()).as(method+" "+path+" "+response.getContentAsString()).isEqualTo(expected);if(expected==204)return Map.of();var value=JSON.readValue(response.getContentAsString(),Map.class);
        var contract=JSON.readTree(Files.readString(Path.of("../../contracts/openapi/trip.yaml").toAbsolutePath().normalize()));
        for(var it=contract.path("paths").fields();it.hasNext();){var entry=it.next();if(path.matches(entry.getKey().replaceAll("\\{[^}]+}","[^/]+"))){var schema=entry.getValue().path(method.toLowerCase()).path("responses").path(String.valueOf(expected)).path("content").path("application/json").path("schema");if(!schema.isMissingNode())vn.smarttravel.trip.shared.web.ContractRequestAdvice.validate(value,JSON.convertValue(schema,Map.class));}}
        return value;
    }
    @Test void allFrozenEditorOperationsHaveRealProviderResponses()throws Exception{
        var tripBody=http("POST","/api/v1/me/trips",body(),201,null,null);UUID trip=id(tripBody.get("trip_id"));String p="/api/v1/trips/"+trip;
        http("GET","/api/v1/me/trips",null,200,null,null);http("GET",p,null,200,null,null);http("PATCH",p,map("name","Updated itinerary"),200,match(trip),null);http("PUT",p+"/state",map("state","PLANNED"),200,match(trip),null);
        UUID segment=id(http("POST",p+"/destinations",map("destination_id",DEST.toString(),"start_date","2026-10-01","end_date","2026-10-04"),201,match(trip),null).get("segment_id"));
        http("GET",p+"/destinations",null,200,null,null);http("GET",p+"/destinations/"+segment,null,200,null,null);http("PATCH",p+"/destinations/"+segment,map("end_date","2026-10-05"),200,match(trip),null);
        var autoDays=(List<Map<String,Object>>)http("GET",p+"/days",null,200,null,null).get("items");
        for(var dRow:autoDays){
            String dt=String.valueOf(dRow.get("date"));
            if("2026-10-02".equals(dt)||"2026-10-03".equals(dt)){
                http("DELETE",p+"/days/"+dRow.get("day_id"),null,204,match(trip),null);
            }
        }
        UUID day=id(http("POST",p+"/days",map("date","2026-10-02"),201,match(trip),null).get("day_id"));String d=p+"/days/"+day;
        http("GET",p+"/days",null,200,null,null);http("GET",d,null,200,null,null);http("PATCH",d,map("date","2026-10-03"),200,match(trip),null);
        UUID item=id(http("POST",d+"/items",item(PLACE),201,match(trip),"item-1").get("item_id")),item2=id(http("POST",d+"/items",item(PLACE2),201,match(trip),"item-2").get("item_id"));
        http("GET",d+"/items",null,200,null,null);http("GET",d+"/items/"+item,null,200,null,null);http("PATCH",d+"/items/"+item,map("note","Updated note"),200,match(trip),null);http("PUT",d+"/items/order",map("item_ids",List.of(item2.toString(),item.toString())),200,match(trip),null);
        var route=map("from_item_id",item.toString(),"to_item_id",item2.toString(),"mode","WALK");http("POST",p+"/route-estimates",route,200,match(trip),null);UUID transfer=id(http("POST",p+"/transfers",route,201,match(trip),null).get("transfer_id"));http("GET",p+"/transfers",null,200,null,null);http("GET",p+"/transfers/"+transfer,null,200,null,null);http("PATCH",p+"/transfers/"+transfer,map("mode","DRIVE"),200,match(trip),null);
        http("POST",p+"/snapshots/refresh",map("item_ids",List.of(item.toString())),202,match(trip),null);http("DELETE",p+"/transfers/"+transfer,null,204,match(trip),null);http("DELETE",d+"/items/"+item,null,204,match(trip),null);http("DELETE",d+"/items/"+item2,null,204,match(trip),null);http("DELETE",d,null,204,match(trip),null);http("DELETE",p+"/destinations/"+segment,null,204,match(trip),null);http("DELETE",p,null,204,match(trip),null);
        assertThat(db.queryForObject("SELECT count(*) FROM trip.outbox_events",Long.class)).isGreaterThan(20);
    }
    @Test void ownerPreconditionCrossTripAndDateBoundariesAreEnforced(){
        UUID trip=create(),day=day(trip),other=create(),otherDay=day(other);
        assertThatThrownBy(()->service.get(trip,OTHER)).isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        assertThatThrownBy(()->service.addItem(trip,USER,otherDay,match(trip),"cross",item(PLACE))).hasMessageContaining("404");
        assertThatThrownBy(()->service.patch(trip,USER,null,map("name","x"))).hasMessageContaining("428");
        assertThatThrownBy(()->service.patch(trip,USER,"\"999\"",map("name","x"))).hasMessageContaining("409");
        // Empty out-of-range days auto-delete when shortening
        service.patch(trip,USER,match(trip),map("end_date","2026-10-03"));
        assertThat(db.queryForList("SELECT local_date::text FROM trip.trip_days WHERE trip_id=? ORDER BY day_no",String.class,trip))
                .containsExactly("2026-10-01","2026-10-02","2026-10-03");
        // Non-empty out-of-range day rejects with DAYS_CONTAIN_ITEMS
        add(trip,day,PLACE);
        assertThatThrownBy(()->service.patch(trip,USER,match(trip),map("end_date","2026-10-01")))
                .isInstanceOf(vn.smarttravel.trip.shared.web.DomainValidationException.class)
                .hasMessageContaining("DAYS_CONTAIN_ITEMS");
    }
    @SuppressWarnings("unchecked")
    @Test void createTripAutoCreatesOrderedDaysAndEnforcesMax60Days(){
        UUID trip=create();
        var dayRows=db.queryForList("SELECT day_no,local_date::text AS local_date FROM trip.trip_days WHERE trip_id=? ORDER BY day_no",trip);
        assertThat(dayRows).hasSize(5);
        for(int i=0;i<5;i++){
            assertThat(((Number)dayRows.get(i).get("day_no")).intValue()).isEqualTo(i+1);
            assertThat(dayRows.get(i).get("local_date")).isEqualTo("2026-10-0"+(i+1));
        }
        var ok60=body();ok60.put("start_date","2026-01-01");ok60.put("end_date","2026-03-01");
        UUID trip60=id(service.create(USER,ok60).get("trip_id"));
        assertThat(db.queryForObject("SELECT count(*) FROM trip.trip_days WHERE trip_id=?",Long.class,trip60)).isEqualTo(60L);
        var over60=body();over60.put("start_date","2026-01-01");over60.put("end_date","2026-03-02");
        assertThatThrownBy(()->service.create(USER,over60))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("TRIP_DURATION_EXCEEDED");
        assertThat(db.queryForObject("SELECT count(*) FROM trip.trips",Long.class)).isEqualTo(2L);
    }
    @SuppressWarnings("unchecked")
    @Test void patchTripExtendShiftAndShortenPoliciesWorkSafely() throws Exception {
        UUID trip=create();
        service.segment(trip,USER,null,match(trip),map("destination_id",DEST,"start_date","2026-10-01","end_date","2026-10-05"));
        // Extend to 7 days
        service.patch(trip,USER,match(trip),map("end_date","2026-10-07"));
        assertThat(db.queryForList("SELECT local_date::text FROM trip.trip_days WHERE trip_id=? ORDER BY day_no",String.class,trip)).hasSize(7);
        var day5=db.queryForObject("SELECT day_id FROM trip.trip_days WHERE trip_id=? AND local_date='2026-10-05'",UUID.class,trip);
        UUID kept=add(trip,day5,PLACE);
        // Shift +2 days (same length 7 days): shifts both trip_days and trip_destinations
        service.patch(trip,USER,match(trip),map("start_date","2026-10-03","end_date","2026-10-09"));
        assertThat(db.queryForList("SELECT local_date::text FROM trip.trip_days WHERE trip_id=? ORDER BY day_no",String.class,trip))
                .first().isEqualTo("2026-10-03");
        var shiftedSeg=db.queryForMap("SELECT start_date::text AS s,end_date::text AS e FROM trip.trip_destinations WHERE trip_id=?",trip);
        assertThat(shiftedSeg).containsEntry("s","2026-10-03").containsEntry("e","2026-10-07");
        assertThat(db.queryForObject("SELECT local_date::text FROM trip.trip_days WHERE day_id=?",String.class,day5)).isEqualTo("2026-10-07");
        // Shorten without policy when out-of-range day has items -> 422 DAYS_CONTAIN_ITEMS with JSON fieldErrors
        service.deleteSegment(trip,USER,id(((List<Map<String,Object>>)service.segments(trip,USER,null).get("items")).getFirst().get("segment_id")),match(trip));
        var conflictResp=mvc.perform(MockMvcRequestBuilders.patch("/api/v1/trips/"+trip)
                .with(jwt().jwt(j->j.subject(USER.toString()).claim("scope","trip:read trip:write")))
                .header("If-Match",match(trip))
                .contentType("application/json")
                .content(JSON.writeValueAsBytes(map("end_date","2026-10-05"))))
                .andReturn().getResponse();
        assertThat(conflictResp.getStatus()).isEqualTo(422);
        var conflictJson=JSON.readTree(conflictResp.getContentAsString());
        assertThat(conflictJson.path("code").asText()).isEqualTo("DAYS_CONTAIN_ITEMS");
        var fe=conflictJson.path("fieldErrors");
        assertThat(fe).hasSize(1);
        assertThat(fe.get(0).path("field").asText()).isEqualTo("out_of_range_day");
        var payload=JSON.readTree(fe.get(0).path("message").asText());
        assertThat(payload.path("day_id").asText()).isEqualTo(day5.toString());
        assertThat(payload.path("local_date").asText()).isEqualTo("2026-10-07");
        assertThat(payload.path("item_count").asInt()).isEqualTo(1);
        assertThat(payload.path("day_no").asInt()).isEqualTo(5);
        // Policy MOVE_TO_LAST_DAY moves item into 2026-10-05 and syncs legs
        var day3=db.queryForObject("SELECT day_id FROM trip.trip_days WHERE trip_id=? AND local_date='2026-10-05'",UUID.class,trip);
        add(trip,day3,PLACE2);
        service.patch(trip,USER,match(trip),map("end_date","2026-10-05","out_of_range_policy","MOVE_TO_LAST_DAY"));
        assertThat(db.queryForList("SELECT local_date::text FROM trip.trip_days WHERE trip_id=? ORDER BY day_no",String.class,trip))
                .containsExactly("2026-10-03","2026-10-04","2026-10-05");
        assertThat(db.queryForObject("SELECT day_id FROM trip.itinerary_items WHERE item_id=?",UUID.class,kept)).isEqualTo(day3);
        assertThat(legs(trip,day3)).hasSize(1);
        // Policy DELETE_ITEMS rejects when locked, succeeds when unlocked
        service.patchItem(trip,USER,day3,kept,match(trip),map("locked",true));
        assertThatThrownBy(()->service.patch(trip,USER,match(trip),map("end_date","2026-10-04","out_of_range_policy","DELETE_ITEMS")))
                .hasMessageContaining("ITEM_LOCKED");
        assertThat(db.queryForObject("SELECT count(*) FROM trip.itinerary_items WHERE trip_id=?",Long.class,trip)).isEqualTo(2L);
        service.patchItem(trip,USER,day3,kept,match(trip),map("locked",false));
        service.patch(trip,USER,match(trip),map("end_date","2026-10-04","out_of_range_policy","DELETE_ITEMS"));
        assertThat(db.queryForObject("SELECT count(*) FROM trip.itinerary_items WHERE trip_id=?",Long.class,trip)).isZero();
        assertThat(db.queryForList("SELECT local_date::text FROM trip.trip_days WHERE trip_id=? ORDER BY day_no",String.class,trip))
                .containsExactly("2026-10-03","2026-10-04");
    }
    @SuppressWarnings("unchecked")
    @Test void ensureDaysIsIdempotentAndSkipsTerminalTrips(){
        UUID trip=create(),day=day(trip);
        long vComplete=version(trip);
        assertThat((List<?>)service.ensureDays(trip,USER,match(trip)).get("items")).hasSize(5);
        assertThat(version(trip)).isEqualTo(vComplete);
        service.deleteDay(trip,USER,day,match(trip));
        assertThat((List<?>)service.days(trip,USER,null).get("items")).hasSize(4);
        long vBeforeEnsure=version(trip);
        var ensured=(List<Map<String,Object>>)service.ensureDays(trip,USER,match(trip)).get("items");
        assertThat(ensured).hasSize(5);
        assertThat(version(trip)).isEqualTo(vBeforeEnsure+1);
        // COMPLETED trip must skip without mutation or version bump
        var dayToDrop=id(ensured.get(1).get("day_id"));
        service.deleteDay(trip,USER,dayToDrop,match(trip));
        service.state(trip,USER,match(trip),"COMPLETED");
        long vCompleted=version(trip);
        assertThat((List<?>)service.ensureDays(trip,USER,match(trip)).get("items")).hasSize(4);
        assertThat(version(trip)).isEqualTo(vCompleted);
        // CANCELLED trip also skips
        service.state(trip,USER,match(trip),"CANCELLED");
        long vCancelled=version(trip);
        assertThat((List<?>)service.ensureDays(trip,USER,match(trip)).get("items")).hasSize(4);
        assertThat(version(trip)).isEqualTo(vCancelled);
    }
    @Test void clearDayItemsProtectsLockedItemsAndKeepsDayRow(){
        UUID trip=create(),day=day(trip),day3=db.queryForObject("SELECT day_id FROM trip.trip_days WHERE trip_id=? AND local_date='2026-10-03'",UUID.class,trip);
        UUID a=add(trip,day,PLACE),b=add(trip,day,PLACE2),c=add(trip,day3,PLACE);
        service.transfer(trip,USER,null,match(trip),map("from_item_id",b,"to_item_id",c,"mode","DRIVE"),false);
        assertThat(legs(trip,day)).hasSize(1);
        service.patchItem(trip,USER,day,a,match(trip),map("locked",true));
        long vBeforeFail=version(trip);
        assertThatThrownBy(()->service.clearDayItems(trip,USER,day,match(trip))).hasMessageContaining("ITEM_LOCKED");
        assertThat(version(trip)).isEqualTo(vBeforeFail);
        assertThat(db.queryForObject("SELECT count(*) FROM trip.itinerary_items WHERE day_id=?",Long.class,day)).isEqualTo(2L);
        service.patchItem(trip,USER,day,a,match(trip),map("locked",false));
        var cleared=service.clearDayItems(trip,USER,day,match(trip));
        assertThat(cleared).containsEntry("day_id",day).containsEntry("deleted_count",2);
        assertThat(db.queryForObject("SELECT count(*) FROM trip.trip_days WHERE day_id=?",Long.class,day)).isEqualTo(1L);
        assertThat(db.queryForObject("SELECT count(*) FROM trip.itinerary_items WHERE day_id=?",Long.class,day)).isZero();
        assertThat(db.queryForObject("SELECT count(*) FROM trip.transfer_items WHERE trip_id=?",Long.class,trip)).isZero();
        assertThat(legs(trip,day)).isEmpty();
        assertThat(db.queryForObject("SELECT count(*) FROM trip.itinerary_items WHERE item_id=?",Long.class,c)).isEqualTo(1L);
    }
    @Test void moveItemPreservesMetadataTransfersAndLockedSlotsWithIdempotency(){
        UUID trip=create(),day1=db.queryForObject("SELECT day_id FROM trip.trip_days WHERE trip_id=? AND local_date='2026-10-01'",UUID.class,trip);
        UUID day2=day(trip);
        UUID recId=UUID.randomUUID();
        var itemBody=item(PLACE);itemBody.put("note","Keep me");itemBody.put("duration_minutes",95);itemBody.put("recommendation_request_id",recId.toString());
        UUID moved=id(service.addItem(trip,USER,day1,match(trip),"mv-src",itemBody).get("item_id"));
        UUID staySrc=add(trip,day1,PLACE2);
        UUID lockedTarget=add(trip,day2,PLACE);
        UUID unlockedTarget=add(trip,day2,PLACE2);
        service.patchItem(trip,USER,day2,lockedTarget,match(trip),map("locked",true));
        var xfer=service.transfer(trip,USER,null,match(trip),map("from_item_id",moved,"to_item_id",staySrc,"mode","WALK"),false);
        assertThat(legs(trip,day1)).hasSize(1);
        assertThat(legs(trip,day2)).hasSize(1);
        // Locked item cannot be moved
        assertThatThrownBy(()->service.moveItem(trip,USER,lockedTarget,match(trip),"mv-lock",map("target_day_id",day1.toString())))
                .hasMessageContaining("ITEM_LOCKED");
        // Cross-trip target day -> 404, foreign user -> 404, stale version -> 409
        UUID otherTrip=create(),otherDay=day(otherTrip);
        assertThatThrownBy(()->service.moveItem(trip,USER,moved,match(trip),"mv-x",map("target_day_id",otherDay.toString())))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        assertThatThrownBy(()->service.moveItem(trip,OTHER,moved,match(trip),"mv-u",map("target_day_id",day2.toString())))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("404");
        assertThatThrownBy(()->service.moveItem(trip,USER,moved,"\"999\"","mv-stale",map("target_day_id",day2.toString())))
                .hasMessageContaining("VERSION_CONFLICT");
        // Move unlocked item to day2 at position 0 (locked item occupies slot 0 -> moved placed after slot 0)
        String beforeMoveVersion=match(trip);
        var moveRes=service.moveItem(trip,USER,moved,beforeMoveVersion,"mv-ok",map("target_day_id",day2.toString(),"position",0));
        long afterMoveVersion=version(trip);
        assertThat(moveRes).containsEntry("item_id",moved).containsEntry("note","Keep me").containsEntry("duration_minutes",95);
        // Idempotent replay returns same item without bumping version; different payload -> 409
        var replay=service.moveItem(trip,USER,moved,beforeMoveVersion,"mv-ok",map("target_day_id",day2.toString(),"position",0));
        assertThat(replay.get("item_id").toString()).isEqualTo(moved.toString());
        assertThat(version(trip)).isEqualTo(afterMoveVersion);
        assertThatThrownBy(()->service.moveItem(trip,USER,moved,beforeMoveVersion,"mv-ok",map("target_day_id",day2.toString(),"position",1)))
                .hasMessageContaining("IDEMPOTENCY_CONFLICT");
        // Preserved metadata & transfer
        var persisted=db.queryForMap("SELECT day_id,note,duration_min,estimated_cost,source,recommendation_request_id,sort_order FROM trip.itinerary_items WHERE item_id=?",moved);
        assertThat(persisted).containsEntry("day_id",day2).containsEntry("note","Keep me").containsEntry("duration_min",95)
                .containsEntry("source","BASIC_RECO").containsEntry("recommendation_request_id",recId);
        assertThat(((Number)persisted.get("estimated_cost")).intValue()).isEqualTo(10000);
        assertThat(db.queryForObject("SELECT count(*) FROM trip.transfer_items WHERE transfer_id=?",Long.class,id(xfer.get("transfer_id")))).isEqualTo(1L);
        // Locked item in target day stayed at sort_order=0; moved item placed at 1; unlocked shifted to 2
        var targetOrder=db.queryForList("SELECT item_id FROM trip.itinerary_items WHERE day_id=? ORDER BY sort_order",UUID.class,day2);
        assertThat(targetOrder).containsExactly(lockedTarget,moved,unlockedTarget);
        // Source day now has 1 item (0 legs); target day has 3 items (2 legs)
        assertThat(legs(trip,day1)).isEmpty();
        assertThat(legs(trip,day2)).hasSize(2);
    }
    @Test void addIdempotencyAndUnavailableCatalogPreserveCommittedSnapshot(){UUID trip=create(),day=day(trip);String before=match(trip);var first=service.addItem(trip,USER,day,before,"stable",item(PLACE));var replay=service.addItem(trip,USER,day,before,"stable",item(PLACE));assertThat(replay.get("item_id").toString()).isEqualTo(first.get("item_id").toString());assertThat(db.queryForObject("SELECT count(*) FROM trip.itinerary_items",Long.class)).isEqualTo(1);assertThatThrownBy(()->service.addItem(trip,USER,day,before,"stable",item(PLACE2))).hasMessageContaining("409");catalogDown=true;assertThat(service.items(trip,USER,day,null).get("items")).asList().hasSize(1);assertThatThrownBy(()->service.addItem(trip,USER,day,match(trip),"down",item(PLACE2))).hasMessageContaining("503");assertThat(db.queryForObject("SELECT count(*) FROM trip.itinerary_items",Long.class)).isEqualTo(1);}
    @Test void concurrentReorderHasOneWinnerAndRetainsAllItems()throws Exception{UUID trip=create(),day=day(trip),a=add(trip,day,PLACE),b=add(trip,day,PLACE2);String version=match(trip);var start=new CountDownLatch(1);var executor=Executors.newFixedThreadPool(2);try{List<Future<Integer>>futures=new ArrayList<>();for(var ids:List.of(List.of(b,a),List.of(a,b)))futures.add(executor.submit(()->{start.await();try{service.order(trip,USER,day,version,ids);return 200;}catch(ResponseStatusException e){return e.getStatusCode().value();}}));start.countDown();assertThat(List.of(futures.get(0).get(),futures.get(1).get())).containsExactlyInAnyOrder(200,409);assertThat(db.queryForObject("SELECT count(*) FROM trip.itinerary_items",Long.class)).isEqualTo(2);}finally{executor.shutdownNow();}}
    @Test void routingFailureHasStraightLineLabelAndNoInventedDuration(){UUID trip=create(),day=day(trip),a=add(trip,day,PLACE),b=add(trip,day,PLACE2);routingDown=true;var result=service.transfer(trip,USER,null,match(trip),map("from_item_id",a,"to_item_id",b,"mode","DRIVE"),true);assertThat(result.get("fallback")).isEqualTo(true);assertThat(result.get("duration_seconds")).isNull();assertThat(((Number)result.get("distance_m")).longValue()).isPositive();}
    @Test void locksCompletedRefreshVisibilityOrderingAndDeletionAreReal(){UUID trip=create(),day=day(trip),item=add(trip,day,PLACE);service.patchItem(trip,USER,day,item,match(trip),map("locked",true));assertThatThrownBy(()->service.patchItem(trip,USER,day,item,match(trip),map("note","change"))).hasMessageContaining("ITEM_LOCKED");service.patchItem(trip,USER,day,item,match(trip),map("locked",false));service.state(trip,USER,match(trip),"COMPLETED");assertThatThrownBy(()->service.refresh(trip,USER,match(trip),List.of(item))).hasMessageContaining("COMPLETED_SNAPSHOT_IMMUTABLE");var visibility=map("event_id",UUID.randomUUID(),"event_type","catalog.place.visibility-changed.v1","schema_version",1,"payload",map("place_id",PLACE,"status","HIDDEN","version",2));events.consume(visibility);events.consume(visibility);var old=map("event_id",UUID.randomUUID(),"event_type","catalog.place.visibility-changed.v1","schema_version",1,"payload",map("place_id",PLACE,"status","PUBLISHED","version",1));events.consume(old);assertThat(db.queryForObject("SELECT unavailable_at IS NOT NULL FROM trip.place_snapshots",Boolean.class)).isTrue();UUID deletion=UUID.randomUUID();var event=map("event_id",UUID.randomUUID(),"event_type","identity.user.deletion-requested.v1","schema_version",1,"aggregate_version",1,"payload",map("user_id",USER,"deletion_request_id",deletion));events.consume(event);events.consume(event);assertThat(db.queryForObject("SELECT count(*) FROM trip.trips",Long.class)).isZero();assertThat(db.queryForObject("SELECT count(*) FROM trip.outbox_events WHERE event_type='domain.user-data-deleted.v1'",Long.class)).isEqualTo(1);assertThatThrownBy(()->service.create(USER,body())).hasMessageContaining("USER_DELETED");}
    @Test void collectionCursorDetectsMutationAndRejectsInvalidBounds(){UUID trip=create(),day=day(trip);add(trip,day,PLACE);add(trip,day,PLACE2);var first=service.paginate(service.items(trip,USER,day,null),1,null);String cursor=first.get("next_cursor").toString();assertThat(service.paginate(service.items(trip,USER,day,null),1,cursor).get("items")).asList().hasSize(1);service.patch(trip,USER,match(trip),map("name","Changed"));assertThatThrownBy(()->service.paginate(service.items(trip,USER,day,null),1,cursor)).hasMessageContaining("CURSOR_VERSION_CONFLICT");assertThatThrownBy(()->service.paginate(service.items(trip,USER,day,null),101,null)).hasMessageContaining("INVALID_LIMIT");}
    @Test void routingCacheReusesProviderAndForeignTransferDoesNotMutateTrip(){
        UUID trip=create(),day=day(trip),a=add(trip,day,PLACE),b=add(trip,day,PLACE2);
        var route=map("from_item_id",a,"to_item_id",b,"mode","WALK");
        var first=service.transfer(trip,USER,null,match(trip),route,true);
        routingDown=true;
        var cached=service.transfer(trip,USER,null,match(trip),route,true);
        assertThat(cached.get("fallback")).isEqualTo(false);
        assertThat(cached.get("duration_seconds")).isEqualTo(first.get("duration_seconds"));
        assertThat(routingCalls.get()).isEqualTo(1);
        UUID other=create(),otherDay=day(other),foreign=add(other,otherDay,PLACE2);
        long before=version(trip);
        assertThatThrownBy(()->service.transfer(trip,USER,null,match(trip),map("from_item_id",a,"to_item_id",foreign,"mode","DRIVE"),false)).hasMessageContaining("404");
        assertThat(version(trip)).isEqualTo(before);
        assertThat(db.queryForObject("SELECT count(*) FROM trip.transfer_items",Long.class)).isZero();
        assertThat(routingCalls.get()).isEqualTo(1);
    }
    @Test void recommendationAttributionIsPersistedAndEmittedOnce(){
        UUID trip=create(),day=day(trip),request=UUID.randomUUID();
        var input=item(PLACE);input.put("recommendation_request_id",request.toString());
        String before=match(trip);
        UUID added=id(service.addItem(trip,USER,day,before,"recommendation",input).get("item_id"));
        assertThat(service.addItem(trip,USER,day,before,"recommendation",input).get("item_id").toString()).isEqualTo(added.toString());
        var stored=db.queryForMap("SELECT source,recommendation_request_id FROM trip.itinerary_items WHERE item_id=?",added);
        assertThat(stored.get("source")).isEqualTo("BASIC_RECO");
        assertThat(stored.get("recommendation_request_id")).isEqualTo(request);
        var messages=db.queryForList("SELECT payload::text FROM trip.outbox_events WHERE event_type='trip.item.added.v1'",String.class);
        assertThat(messages).hasSize(1);
        assertThat(messages.getFirst()).contains(request.toString(),added.toString());
    }
    @Test void catalogCurrencyRejectionRollsBackAndRoutingTimeoutFallsBackWithinBound(){
        UUID trip=create(),day=day(trip);long before=version(trip);catalogCurrency="USD";
        assertThatThrownBy(()->add(trip,day,PLACE)).hasMessageContaining("PLACE_CURRENCY_INVALID");
        assertThat(version(trip)).isEqualTo(before);
        assertThat(db.queryForObject("SELECT count(*) FROM trip.itinerary_items",Long.class)).isZero();
        catalogCurrency="VND";UUID a=add(trip,day,PLACE),b=add(trip,day,PLACE2);
        routingDelayMillis=3500;long started=System.nanoTime();
        var result=service.transfer(trip,USER,null,match(trip),map("from_item_id",a,"to_item_id",b,"mode","DRIVE"),true);
        assertThat(java.time.Duration.ofNanos(System.nanoTime()-started)).isLessThan(java.time.Duration.ofSeconds(3));
        assertThat(result.get("fallback")).isEqualTo(true);
        assertThat(result.get("duration_seconds")).isNull();
        assertThat(db.queryForObject("SELECT count(*) FROM trip.route_estimates",Long.class)).isZero();
    }
    @Test void frozenMaximumNameLengthIsPersistedWithoutTruncation(){var input=body();input.put("name","x".repeat(1024));var result=service.create(USER,input);assertThat(result.get("name")).isEqualTo(input.get("name"));}
    @Test void sharedSnapshotCannotRefreshThroughAnotherVisitToALockedPlace(){
        UUID trip=create(),day=day(trip),locked=add(trip,day,PLACE),other=add(trip,day,PLACE);
        service.patchItem(trip,USER,day,locked,match(trip),map("locked",true));
        long before=version(trip);catalogVersion=2;
        assertThatThrownBy(()->service.refresh(trip,USER,match(trip),List.of(other))).hasMessageContaining("ITEM_LOCKED");
        assertThatThrownBy(()->service.addItem(trip,USER,day,match(trip),"locked-place",item(PLACE))).hasMessageContaining("ITEM_LOCKED");
        assertThat(version(trip)).isEqualTo(before);
        assertThat(service.items(trip,USER,day,locked).get("source_version")).isEqualTo(1L);
        assertThat(db.queryForObject("SELECT count(*) FROM trip.itinerary_items",Long.class)).isEqualTo(2);
    }
    @Test void addingRepeatedVisitCannotReplaceCompletedSnapshot(){
        UUID trip=create(),day=day(trip),item=add(trip,day,PLACE);
        service.state(trip,USER,match(trip),"COMPLETED");catalogVersion=2;
        assertThatThrownBy(()->service.addItem(trip,USER,day,match(trip),"completed-place",item(PLACE))).hasMessageContaining("COMPLETED_SNAPSHOT_IMMUTABLE");
        assertThat(service.items(trip,USER,day,item).get("source_version")).isEqualTo(1L);
        assertThat(db.queryForObject("SELECT count(*) FROM trip.itinerary_items",Long.class)).isEqualTo(1);
    }
    @Test void refreshedAndReplacedPlacesUpdateBudgetAndUnknownPriceWarnings(){
        UUID trip=create(),day=day(trip),item=add(trip,day,PLACE);
        assertThat(service.warnings(trip,USER)).doesNotContain("BUDGET_EXCEEDED","PRICE_UNKNOWN");
        catalogVersion=2;catalogPrice=60000;service.refresh(trip,USER,match(trip),List.of(item));
        assertThat(service.warnings(trip,USER)).contains("BUDGET_EXCEEDED");
        catalogPrice=null;service.patchItem(trip,USER,day,item,match(trip),map("place_id",PLACE2));
        assertThat(service.warnings(trip,USER)).contains("PRICE_UNKNOWN").doesNotContain("BUDGET_EXCEEDED");
    }
    @Test void deletionWaitsForUncommittedCreateAndPurgesItBeforeAcknowledging()throws Exception{
        var created=new CountDownLatch(1);var release=new CountDownLatch(1);var deleting=new CountDownLatch(1);
        var executor=Executors.newFixedThreadPool(2);
        try{
            var create=executor.submit(()->new org.springframework.transaction.support.TransactionTemplate(transactions).execute(status->{
                service.create(USER,body());created.countDown();
                try{if(!release.await(10,TimeUnit.SECONDS))throw new IllegalStateException("Test release timeout");}catch(InterruptedException error){throw new IllegalStateException(error);}
                return true;
            }));
            assertThat(created.await(10,TimeUnit.SECONDS)).isTrue();
            var delete=executor.submit(()->{deleting.countDown();events.consume(map("event_id",UUID.randomUUID(),"event_type","identity.user.deletion-requested.v1","schema_version",1,"aggregate_version",1,"payload",map("user_id",USER,"deletion_request_id",UUID.randomUUID())));});
            assertThat(deleting.await(5,TimeUnit.SECONDS)).isTrue();
            assertThatThrownBy(()->delete.get(200,TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
            assertThat(db.queryForObject("SELECT count(*) FROM trip.outbox_events WHERE event_type='domain.user-data-deleted.v1'",Long.class)).isZero();
            release.countDown();create.get(10,TimeUnit.SECONDS);delete.get(10,TimeUnit.SECONDS);
            assertThat(db.queryForObject("SELECT count(*) FROM trip.trips",Long.class)).isZero();
            assertThat(db.queryForObject("SELECT count(*) FROM trip.audit_logs WHERE actor_id=?",Long.class,USER)).isZero();
            assertThatThrownBy(()->service.create(USER,body())).hasMessageContaining("USER_DELETED");
        }finally{release.countDown();executor.shutdownNow();}
    }
    @Test void placeUpsertOnlyUpdatesAvailabilityAndPreservesLockedCompletedContent(){
        UUID trip=create(),day=day(trip),item=add(trip,day,PLACE);service.patchItem(trip,USER,day,item,match(trip),map("locked",true));service.state(trip,USER,match(trip),"COMPLETED");
        var payload=snapshot(PLACE);payload.put("status","HIDDEN");payload.put("version",2);payload.put("name","New external content");
        events.consume(map("event_id",UUID.randomUUID(),"event_type","catalog.place.upserted.v1","schema_version",1,"payload",payload));
        var saved=service.items(trip,USER,day,item);assertThat(((Map<?,?>)saved.get("snapshot")).get("name")).isEqualTo("Synthetic licensed place");assertThat(saved.get("source_version")).isEqualTo(1L);assertThat(service.warnings(trip,USER)).contains("PLACE_UNAVAILABLE");
        payload.put("status","PUBLISHED");payload.put("version",1);events.consume(map("event_id",UUID.randomUUID(),"event_type","catalog.place.upserted.v1","schema_version",1,"payload",payload));assertThat(service.warnings(trip,USER)).contains("PLACE_UNAVAILABLE");
    }
    @Test void destinationProjectionChangesWarningsAndRejectsStaleActivation(){
        UUID trip=create();service.segment(trip,USER,null,match(trip),map("destination_id",DEST,"start_date","2026-10-01","end_date","2026-10-05"));
        java.util.function.BiConsumer<String,Long> status=(value,version)->events.consume(map("event_id",UUID.randomUUID(),"event_type","catalog.destination.changed.v1","schema_version",1,"payload",map("destination_id",DEST,"status",value,"version",version)));
        status.accept("INACTIVE",2L);assertThat(service.warnings(trip,USER)).contains("DESTINATION_UNAVAILABLE");long version=version(trip);
        status.accept("ACTIVE",1L);assertThat(version(trip)).isEqualTo(version);assertThat(service.warnings(trip,USER)).contains("DESTINATION_UNAVAILABLE");
        status.accept("ACTIVE",3L);assertThat(service.warnings(trip,USER)).doesNotContain("DESTINATION_UNAVAILABLE");
    }
    @Test void destinationInactivationSerializesBeforeSegmentValidationAndInsert()throws Exception{
        UUID trip=create();String before=match(trip);var inactive=new CountDownLatch(1);var release=new CountDownLatch(1);var adding=new CountDownLatch(1);var executor=Executors.newFixedThreadPool(2);
        try{
            var event=executor.submit(()->new org.springframework.transaction.support.TransactionTemplate(transactions).execute(status->{
                events.consume(map("event_id",UUID.randomUUID(),"event_type","catalog.destination.changed.v1","schema_version",1,"payload",map("destination_id",DEST,"status","INACTIVE","version",2)));
                inactive.countDown();try{if(!release.await(10,TimeUnit.SECONDS))throw new IllegalStateException("Test release timeout");}catch(InterruptedException error){throw new IllegalStateException(error);}return true;
            }));
            assertThat(inactive.await(10,TimeUnit.SECONDS)).isTrue();
            var add=executor.submit(()->{adding.countDown();return service.segment(trip,USER,null,before,map("destination_id",DEST,"start_date","2026-10-01","end_date","2026-10-05"));});
            assertThat(adding.await(5,TimeUnit.SECONDS)).isTrue();assertThatThrownBy(()->add.get(200,TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
            release.countDown();event.get(10,TimeUnit.SECONDS);assertThatThrownBy(()->add.get(10,TimeUnit.SECONDS)).hasCauseInstanceOf(ResponseStatusException.class).hasStackTraceContaining("DESTINATION_UNAVAILABLE");
            assertThat(db.queryForObject("SELECT count(*) FROM trip.trip_destinations",Long.class)).isZero();
        }finally{release.countDown();executor.shutdownNow();}
    }

    @Test
    @SuppressWarnings("unchecked")
    void v9RoutingModeScheduleQuotaAndLazyResetsWorkOnRealPostgres() throws Exception {
        // Legacy default on V9 migration keeps DRIVE, while new trips default to MOTORBIKE
        UUID created = create();
        assertThat(service.get(created, USER)).containsEntry("default_transport_mode", "MOTORBIKE");
        UUID dayId = day(created);
        UUID a = add(created, dayId, PLACE);
        UUID b = add(created, dayId, PLACE2);
        var autoLegs = legs(created, dayId);
        assertThat(autoLegs).hasSize(1);
        assertThat(autoLegs.getFirst()).containsEntry("mode", "MOTORBIKE");

        // Update trip default_transport_mode to SELF_MANAGED; new leg starts SELF_MANAGED
        service.patch(created, USER, match(created), map("default_transport_mode", "SELF_MANAGED"));
        assertThat(service.get(created, USER)).containsEntry("default_transport_mode", "SELF_MANAGED");
        add(created, dayId, PLACE);
        var afterSelfManaged = legs(created, dayId);
        assertThat(afterSelfManaged).hasSize(2);
        assertThat(afterSelfManaged.get(1)).containsEntry("mode", "SELF_MANAGED").containsEntry("status", "SELF_MANAGED");

        // Update day start_time and item planned_start/activity_type + clear note to empty string
        String dayPath = "/api/v1/trips/" + created + "/days/" + dayId;
        var patchedDay = http("PATCH", dayPath, map("start_time", "09:30"), 200, match(created), null);
        assertThat(patchedDay).containsEntry("start_time", "09:30");
        var patchedItem = http("PATCH", dayPath + "/items/" + a,
            map("planned_start", "14:30", "activity_type", "LUNCH", "note", ""), 200, match(created), null);
        assertThat(patchedItem).containsEntry("planned_start", "14:30").containsEntry("activity_type", "LUNCH").containsEntry("note", "");

        // GET .../schedule returns OUTSIDE_MEAL_WINDOW warning with suggested_start=11:30 & HOURS_UNKNOWN note excluded
        var scheduleResp = mvc.perform(MockMvcRequestBuilders.get(dayPath + "/schedule")
                .with(jwt().jwt(j -> j.subject(USER.toString()).claim("scope", "trip:read trip:write"))))
            .andReturn().getResponse();
        assertThat(scheduleResp.getStatus()).isEqualTo(200);
        var schedule = JSON.readValue(scheduleResp.getContentAsString(), Map.class);
        assertThat(schedule).containsEntry("start_time", "09:30").containsEntry("warning_count", 1);
        var schedItems = (List<Map<String, Object>>) schedule.get("items");
        assertThat(schedItems.getFirst().get("suggested_start")).isEqualTo("11:30");
        assertThat((List<String>) schedItems.getFirst().get("notes")).contains("HOURS_UNKNOWN");

        // Clear planned_start back to null
        var cleared = http("PATCH", dayPath + "/items/" + a, map("planned_start", null), 200, match(created), null);
        assertThat(cleared.get("planned_start")).isNull();

        // Atomic routing_daily_quota enforcement
        db.update("DELETE FROM trip.routing_daily_quota");
        assertThat(store.consumeDailyQuota("geoapify_global_credits", "ALL", 2, 3)).contains(2);
        assertThat(store.consumeDailyQuota("geoapify_global_credits", "ALL", 2, 3)).isEmpty();
        assertThat(store.currentDailyQuota("geoapify_global_credits", "ALL")).isEqualTo(2);
        assertThat(store.consumeDailyQuota("geoapify_global_credits", "ALL", 1, 3)).contains(3);

        // Lazy leg retention resets only expired GEOAPIFY READY legs, preserving fresh ones
        UUID freshTrip = create(), freshDay = day(freshTrip);
        add(freshTrip, freshDay, PLACE); add(freshTrip, freshDay, PLACE2); add(freshTrip, freshDay, PLACE);
        var rLegs = legs(freshTrip, freshDay);
        UUID expiredLeg = id(rLegs.get(0).get("leg_id"));
        UUID freshLeg = id(rLegs.get(1).get("leg_id"));
        db.update("UPDATE trip.day_travel_legs SET status='READY',distance_m=1500,duration_seconds=300,fallback=false,route_payload='{\"provider\":\"GEOAPIFY\"}'::jsonb,updated_at=now()-interval '31 days' WHERE leg_id=?", expiredLeg);
        db.update("UPDATE trip.day_travel_legs SET status='READY',distance_m=1200,duration_seconds=240,fallback=false,route_payload='{\"provider\":\"GEOAPIFY\"}'::jsonb,updated_at=now()-interval '5 days' WHERE leg_id=?", freshLeg);
        var retentionService = new DayTravelService(store, null, routingAdapter, 30, false);
        var afterRetention = (List<Map<String, Object>>) retentionService.list(freshTrip, USER, freshDay).get("items");
        assertThat(afterRetention.get(0)).containsEntry("status", "PENDING").containsEntry("distance_m", null);
        assertThat(afterRetention.get(1)).containsEntry("status", "READY").containsEntry("distance_m", 1200);

        // Lazy 6h fallback retry cooldown (when Geoapify active and global credits remain)
        UUID oldFb = expiredLeg;
        db.update("UPDATE trip.day_travel_legs SET status='FALLBACK',fallback=true,distance_m=1000,duration_seconds=NULL,updated_at=now()-interval '7 hours' WHERE leg_id=?", oldFb);
        db.update("UPDATE trip.day_travel_legs SET status='FALLBACK',fallback=true,distance_m=1000,duration_seconds=NULL,updated_at=now()-interval '2 hours' WHERE leg_id=?", freshLeg);
        var geoAdapter = new vn.smarttravel.trip.itinerary.client.RoutingAdapter(store, "http://127.0.0.1:1/unused", "geoapify", "test-key", "http://127.0.0.1:1/unused", 15, 2800, 1000);
        var retryService = new DayTravelService(store, null, geoAdapter, 0, true);
        var afterRetry = (List<Map<String, Object>>) retryService.list(freshTrip, USER, freshDay).get("items");
        assertThat(afterRetry.get(0)).containsEntry("status", "PENDING");
        assertThat(afterRetry.get(1)).containsEntry("status", "FALLBACK");

        // Column default check (existing row default 'DRIVE' was migrated by V9 step 1, new column default is 'MOTORBIKE')
        String colDefault = db.queryForObject(
            "SELECT column_default FROM information_schema.columns WHERE table_schema='trip' AND table_name='trips' AND column_name='default_transport_mode'",
            String.class
        );
        assertThat(colDefault).contains("MOTORBIKE");
        // Unused variable sanity
        assertThat(b).isNotNull();
    }

    @Test
    @SuppressWarnings("unchecked")
    void seededCreateTripSupportsIdempotencySkipsUnavailablePlacesAndBuildsLegsAtomically() throws Exception {
        missingCatalogPlaces = Set.of(MISSING_PLACE);
        statusByPlace = Map.of(PLACE3, "HIDDEN");
        var seededPayload = map(
            "name", "Seeded Template Trip",
            "start_date", "2026-11-01",
            "end_date", "2026-11-02",
            "timezone", "Asia/Ho_Chi_Minh",
            "currency", "VND",
            "default_transport_mode", "MOTORBIKE",
            "days", List.of(
                map(
                    "day_offset", 0,
                    "start_time", "08:30",
                    "items", List.of(
                        map("place_id", PLACE.toString(), "duration_minutes", 90, "planned_start", "08:30", "activity_type", "VISIT", "note", "Stop A"),
                        map("place_id", MISSING_PLACE.toString(), "duration_minutes", 60, "planned_start", "11:30", "activity_type", "LUNCH", "note", "Missing Stop"),
                        map("place_id", PLACE2.toString(), "duration_minutes", 60, "planned_start", "13:00", "activity_type", "VISIT", "note", "Stop B")
                    )
                ),
                map(
                    "day_offset", 1,
                    "start_time", "09:00",
                    "items", List.of(
                        map("place_id", PLACE3.toString(), "duration_minutes", 60, "planned_start", "09:00", "activity_type", "VISIT", "note", "Hidden Stop")
                    )
                )
            )
        );
        var created = http("POST", "/api/v1/me/trips", seededPayload, 201, null, "tpl-idem-key-1");
        UUID tripId = id(created.get("trip_id"));
        assertThat(created).containsEntry("requested_count", 4).containsEntry("added_count", 2);
        var skipped = (List<Map<String, Object>>) created.get("skipped_places");
        assertThat(skipped).hasSize(2);
        assertThat(skipped.stream().map(m -> m.get("name").toString())).containsExactly("Missing Stop", "Hidden Stop");

        // Replay with identical Idempotency-Key returns same trip_id without creating a second trip
        var replay = http("POST", "/api/v1/me/trips", seededPayload, 201, null, "tpl-idem-key-1");
        assertThat(replay.get("trip_id").toString()).isEqualTo(tripId.toString());
        assertThat(db.queryForObject("SELECT count(*) FROM trip.trips", Long.class)).isEqualTo(1L);

        // Same key with mismatched payload returns 409 IDEMPOTENCY_CONFLICT
        var modifiedPayload = new LinkedHashMap<>(seededPayload);
        modifiedPayload.put("name", "Different Name");
        var conflictResp = mvc.perform(MockMvcRequestBuilders.post("/api/v1/me/trips")
                .with(jwt().jwt(j -> j.subject(USER.toString()).claim("scope", "trip:read trip:write")))
                .header("Idempotency-Key", "tpl-idem-key-1")
                .contentType("application/json")
                .content(JSON.writeValueAsBytes(modifiedPayload)))
            .andReturn().getResponse();
        assertThat(conflictResp.getStatus()).isEqualTo(409);
        assertThat(conflictResp.getContentAsString()).contains("IDEMPOTENCY_CONFLICT");

        // Verify snapshots, custom day start_time, items, travel legs, and outbox events created in 1 tx
        var daysList = (List<Map<String, Object>>) service.days(tripId, USER, null).get("items");
        assertThat(daysList).hasSize(2);
        assertThat(daysList.get(0)).containsEntry("start_time", "08:30");
        assertThat(daysList.get(1)).containsEntry("start_time", "09:00");
        UUID d1 = id(daysList.get(0).get("day_id"));
        assertThat(legs(tripId, d1)).hasSize(1);
        assertThat(legs(tripId, d1).getFirst()).containsEntry("mode", "MOTORBIKE");
        assertThat(db.queryForObject("SELECT count(*) FROM trip.itinerary_items WHERE trip_id=?", Long.class, tripId)).isEqualTo(2L);
        assertThat(db.queryForObject("SELECT count(*) FROM trip.place_snapshots WHERE trip_id=?", Long.class, tripId)).isEqualTo(2L);
        assertThat(db.queryForObject("SELECT count(*) FROM trip.outbox_events WHERE event_type='trip.item.added.v1'", Long.class)).isEqualTo(2L);
    }

    @Test
    @SuppressWarnings("unchecked")
    void optimizeEndpointIsNonMutatingEnforcesQuotasGlobalReserve503AndSeparateMatrixCache() throws Exception {
        UUID trip = create(), dayId = day(trip);
        UUID a = add(trip, dayId, PLACE);
        UUID b = add(trip, dayId, PLACE2);
        UUID c = add(trip, dayId, PLACE3);
        long versionBefore = version(trip);
        List<UUID> orderBefore = List.of(a, b, c);

        // First populate single-leg geometry cache for PLACE->PLACE2
        routeGeometry = map("type", "LineString", "coordinates", List.of(List.of(106.66, 10.76), List.of(106.68, 10.76)));
        worker.processOne();
        String legCacheKey = db.queryForObject("SELECT route_key FROM trip.route_estimates LIMIT 1", String.class);
        String legPayloadBefore = db.queryForObject("SELECT route_payload::text FROM trip.route_estimates WHERE route_key=?", String.class, legCacheKey);
        assertThat(legPayloadBefore).contains("LineString");

        // Configure matrix where order [a, c, b] is strictly shorter than [a, b, c]
        customMatrixRows = List.of(
            List.of(map("distance", 0, "time", 0), map("distance", 9000, "time", 900), map("distance", 1000, "time", 120)),
            List.of(map("distance", 9000, "time", 900), map("distance", 0, "time", 0), map("distance", 1000, "time", 120)),
            List.of(map("distance", 1000, "time", 120), map("distance", 1000, "time", 120), map("distance", 0, "time", 0))
        );
        String optimizePath = "/api/v1/trips/" + trip + "/days/" + dayId + "/optimize";
        var resp = mvc.perform(MockMvcRequestBuilders.post(optimizePath)
                .with(jwt().jwt(j -> j.subject(USER.toString()).claim("scope", "trip:read trip:write")))
                .contentType("application/json")
                .content(JSON.writeValueAsBytes(map("keep_first", true, "keep_last", false))))
            .andReturn().getResponse();
        assertThat(resp.getStatus()).as(resp.getContentAsString()).isEqualTo(200);
        var proposal = JSON.readValue(resp.getContentAsString(), Map.class);
        assertThat(proposal).containsEntry("improved", true).containsEntry("algorithm", "EXACT");
        assertThat((List<String>) proposal.get("proposed_item_ids")).containsExactly(a.toString(), c.toString(), b.toString());

        // DB order and trip version MUST remain untouched
        assertThat(version(trip)).isEqualTo(versionBefore);
        var orderAfter = db.queryForList("SELECT item_id FROM trip.itinerary_items WHERE day_id=? ORDER BY sort_order", UUID.class, dayId);
        assertThat(orderAfter).isEqualTo(orderBefore);

        // Single-leg geometry cache entry MUST remain intact (matrix uses matrix: prefix)
        String legPayloadAfter = db.queryForObject("SELECT route_payload::text FROM trip.route_estimates WHERE route_key=?", String.class, legCacheKey);
        assertThat(legPayloadAfter).isEqualTo(legPayloadBefore);

        // Remaining 4 calls hit 5/user/day cap; 6th call returns 429 ROUTING_QUOTA_EXCEEDED
        for (int i = 0; i < 4; i++) {
            var ok = mvc.perform(MockMvcRequestBuilders.post(optimizePath)
                    .with(jwt().jwt(j -> j.subject(USER.toString()).claim("scope", "trip:read trip:write"))))
                .andReturn().getResponse();
            assertThat(ok.getStatus()).isEqualTo(200);
        }
        var sixth = mvc.perform(MockMvcRequestBuilders.post(optimizePath)
                .with(jwt().jwt(j -> j.subject(USER.toString()).claim("scope", "trip:read trip:write"))))
            .andReturn().getResponse();
        assertThat(sixth.getStatus()).isEqualTo(429);
        assertThat(sixth.getContentAsString()).contains("ROUTING_QUOTA_EXCEEDED");

        // Another user with stub failing -> 503 ROUTING_UNAVAILABLE without mutating DB
        matrixDown = true;
        db.update("DELETE FROM trip.route_estimates");
        var failed = mvc.perform(MockMvcRequestBuilders.post(optimizePath)
                .with(jwt().jwt(j -> j.subject(OTHER.toString()).claim("scope", "trip:read trip:write"))))
            .andReturn().getResponse();
        assertThat(failed.getStatus()).isEqualTo(404); // OTHER doesn't own USER's trip
        db.update("DELETE FROM trip.routing_daily_quota");
        var failedOwner = mvc.perform(MockMvcRequestBuilders.post(optimizePath)
                .with(jwt().jwt(j -> j.subject(USER.toString()).claim("scope", "trip:read trip:write"))))
            .andReturn().getResponse();
        assertThat(failedOwner.getStatus()).isEqualTo(503);
        assertThat(version(trip)).isEqualTo(versionBefore);

        // Verify global reserve enforcement (1800 allowed, 1801 refused) against real PostgreSQL routing_daily_quota
        matrixDown = false;
        db.update("DELETE FROM trip.routing_daily_quota");
        db.update("DELETE FROM trip.route_estimates");
        String stubMatrixUrl = "http://127.0.0.1:" + stub.getAddress().getPort() + "/matrix";
        var geoMatrixAdapter = new vn.smarttravel.trip.itinerary.client.RoutingAdapter(
            store, "http://127.0.0.1:1/unused", stubMatrixUrl, "geoapify", "test-key",
            "http://127.0.0.1:1/unused", stubMatrixUrl, 15, 2800, 1000, 5
        );
        List<Map<String, Object>> twoStops = List.of(map("latitude", 10.76, "longitude", 106.66), map("latitude", 10.78, "longitude", 106.68));
        customMatrixRows = List.of(
            List.of(map("distance", 0, "time", 0), map("distance", 1200, "time", 180)),
            List.of(map("distance", 1300, "time", 200), map("distance", 0, "time", 0))
        );
        db.update("INSERT INTO trip.routing_daily_quota(quota_date,scope,actor_key,used_count) VALUES (CURRENT_DATE,'geoapify_global_credits','ALL',1796)");
        assertThat(geoMatrixAdapter.routeMatrix(twoStops, "MOTORBIKE", UUID.randomUUID()).creditsUsed()).isEqualTo(4);
        assertThat(store.currentDailyQuota("geoapify_global_credits", "ALL")).isEqualTo(1800);
        db.update("DELETE FROM trip.route_estimates");
        assertThatThrownBy(() -> geoMatrixAdapter.routeMatrix(twoStops, "MOTORBIKE", UUID.randomUUID()))
            .isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                assertThat(e.getStatusCode().value()).isEqualTo(429);
                assertThat(e.getReason()).isEqualTo("ROUTING_QUOTA_EXCEEDED");
            });
    }
    @AfterAll static void stop(){stub.stop(0);}
}
