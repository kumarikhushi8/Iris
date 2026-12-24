import { Module } from "@nestjs/common";
import { GithubModule } from "../github/github.module";
import { QueueModule } from "../queue/queue.module";
import { ApprovalController } from "./approval.controller";
import { ApprovalService } from "./approval.service";

@Module({
  imports: [GithubModule, QueueModule],
  controllers: [ApprovalController],
  providers: [ApprovalService],
  exports: [ApprovalService],
})
export class ApprovalModule {}
