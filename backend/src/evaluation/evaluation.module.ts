import { Module } from "@nestjs/common";
import { AiModule } from "../ai/ai.module";
import { RetrievalModule } from "../retrieval/retrieval.module";
import { EvaluationController } from "./evaluation.controller";
import { EvaluationRunnerService } from "./evaluation-runner.service";

@Module({
  imports: [AiModule, RetrievalModule],
  controllers: [EvaluationController],
  providers: [EvaluationRunnerService],
})
export class EvaluationModule {}
