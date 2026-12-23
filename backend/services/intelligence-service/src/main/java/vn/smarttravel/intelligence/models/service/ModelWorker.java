package vn.smarttravel.intelligence.models.service;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.*;
import org.springframework.stereotype.Component;

@Component
@EnableScheduling
@ConditionalOnProperty(name="intelligence.workers-enabled",havingValue="true",matchIfMissing=true)
public class ModelWorker {
    private final ModelService models;
    public ModelWorker(ModelService models){this.models=models;}
    @Scheduled(fixedDelayString="${intelligence.training-poll-ms:1000}") public void train(){models.claim().ifPresent(id->{try{models.train(id);}catch(Exception ex){models.fail(id,"TRAINING_FAILED");}});}
}
