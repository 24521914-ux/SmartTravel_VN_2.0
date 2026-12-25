package vn.smarttravel.identity.notifications.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.transaction.support.TransactionCallbackWithoutResult;
import org.springframework.transaction.support.TransactionTemplate;
import vn.smarttravel.identity.notifications.client.CommunityContributionClient;
import vn.smarttravel.identity.notifications.repository.NotificationRepository;
import vn.smarttravel.identity.security.service.CurrentUser;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class NotificationConsumerTests {
    private final ObjectMapper json = new ObjectMapper();

    private TransactionTemplate immediateTx() {
        var tx = mock(TransactionTemplate.class);
        doAnswer(inv -> {
            inv.getArgument(0, java.util.function.Consumer.class).accept(new SimpleTransactionStatus());
            return null;
        }).when(tx).executeWithoutResult(any());
        return tx;
    }

    @Test
    void loadsFrozenNotificationSchemasFromClasspath() {
        var consumer = new NotificationConsumer(json, mock(NotificationRepository.class), mock(CurrentUser.class), immediateTx(), null, true);
        assertThat(consumer.supportedEventTypes()).containsExactlyInAnyOrder(
                "catalog.business-claim.reviewed.v1",
                "community.review.changed.v1",
                "community.review.reported.v1",
                "trip.changed.v1",
                "catalog.contribution.applied.v1",
                "catalog.contribution.rejected.v1",
                "intelligence.model.deployed.v1");
    }

    @Test
    void rejectsMalformedOrExtraFieldPayloadsAndWrongAggregateType() {
        var consumer = new NotificationConsumer(json, mock(NotificationRepository.class), mock(CurrentUser.class), immediateTx(), null, true);
        UUID modelId = UUID.randomUUID();
        ObjectNode badModel = json.createObjectNode();
        badModel.put("event_id", UUID.randomUUID().toString())
                .put("event_type", "intelligence.model.deployed.v1")
                .put("schema_version", 1)
                .put("aggregate_type", "ranking_deployment")
                .put("aggregate_id", modelId.toString())
                .put("aggregate_version", 1)
                .put("occurred_at", Instant.now().toString())
                .put("producer", "intelligence")
                .put("correlation_id", UUID.randomUUID().toString())
                .putNull("causation_id")
                .put("traceparent", "00-0123456789abcdef0123456789abcdef-0123456789abcdef-01");
        badModel.putObject("payload")
                .put("use_case", "PLACE_RECOMMENDATION")
                .put("model_version_id", modelId.toString())
                .put("deployment_id", UUID.randomUUID().toString())
                .put("reason", "deploy");

        assertThatThrownBy(() -> consumer.accept(badModel))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Invalid notification event");

        // Extra field forbidden by additionalProperties: false
        badModel.put("aggregate_type", "model");
        ((ObjectNode) badModel.get("payload")).put("unexpected", "boom");
        assertThatThrownBy(() -> consumer.accept(badModel))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void sanitizesRawProducerReasonAndMapsAllowlistedErrorCode() {
        var repo = mock(NotificationRepository.class);
        var client = mock(CommunityContributionClient.class);
        UUID contributionId = UUID.randomUUID();
        UUID commandId = UUID.randomUUID();
        UUID contributorId = UUID.randomUUID();
        UUID eventId = UUID.randomUUID();

        when(repo.isProcessed(eventId)).thenReturn(false);
        when(client.lookup(contributionId, commandId)).thenReturn(Optional.of(
                new CommunityContributionClient.ContributionOwner(contributionId, commandId, contributorId, contributorId, "APPLYING")));
        when(repo.lockUsersForUpdate(any())).thenReturn(Map.of(contributorId, "ACTIVE"));
        when(repo.claim(eventId)).thenReturn(true);

        var consumer = new NotificationConsumer(json, repo, mock(CurrentUser.class), immediateTx(), client, true);
        ObjectNode event = json.createObjectNode();
        event.put("event_id", eventId.toString())
                .put("event_type", "catalog.contribution.rejected.v1")
                .put("schema_version", 1)
                .put("aggregate_type", "contribution")
                .put("aggregate_id", contributionId.toString())
                .put("aggregate_version", 1)
                .put("occurred_at", Instant.now().toString())
                .put("producer", "catalog")
                .put("correlation_id", UUID.randomUUID().toString())
                .putNull("causation_id")
                .put("traceparent", "00-0123456789abcdef0123456789abcdef-0123456789abcdef-01");
        event.putObject("payload")
                .put("command_id", commandId.toString())
                .put("contribution_id", contributionId.toString())
                .put("error_code", "UNKNOWN_INJECTED_CODE")
                .put("reason", "<script>alert(1)</script> https://evil.example/phish");

        consumer.accept(event);

        var payloadCap = ArgumentCaptor.forClass(String.class);
        verify(repo, times(1)).create(eq(contributorId), eq(eventId), eq("catalog.contribution.rejected.v1"), payloadCap.capture());
        String saved = payloadCap.getValue();
        assertThat(saved).contains("\"error_code\":\"OTHER\"");
        assertThat(saved).doesNotContain("<script>");
        assertThat(saved).doesNotContain("evil.example");
    }
}
