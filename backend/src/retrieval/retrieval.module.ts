import { Module } from "@nestjs/common";
import { GithubModule } from "../github/github.module";
import { DiagnosisContextService } from "./diagnosis-context.service";
import { LogNormalizationService } from "./log-normalization.service";
import { StructuralRetrievalService } from "./structural-retrieval.service";
import { InfraClassifierService } from "./infra-classifier.service";
import { EmbeddingService } from "./embedding.service";

const services = [
  LogNormalizationService, StructuralRetrievalService, InfraClassifierService, EmbeddingService, DiagnosisContextService,
];

@Module({ imports: [GithubModule], providers: services, exports: services })
export class RetrievalModule {}
