package vn.smarttravel.intelligence.models.service;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import vn.smarttravel.intelligence.recommendations.service.BasicService;

/** Runs data retention and artifact cleanup separately from legacy ML training polling. */
@Component
@EnableScheduling
@ConditionalOnProperty(name = "intelligence.retention-enabled", havingValue = "true", matchIfMissing = false)
public class RetentionWorker {
    private final ModelService models;
    private final BasicService basic;

    public RetentionWorker(ModelService models, BasicService basic) {
        this.models = models;
        this.basic = basic;
    }

    @Scheduled(
            initialDelayString = "${intelligence.retention-initial-delay-ms:60000}",
            fixedDelayString = "${intelligence.retention-poll-ms:86400000}")
    public void retention() {
        basic.retention();
        models.cleanup();
    }
}
