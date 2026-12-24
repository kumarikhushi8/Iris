import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { PipelineController } from "./pipeline.controller";

@Module({
  imports: [DatabaseModule],
  controllers: [PipelineController],
})
export class PipelineModule {}
