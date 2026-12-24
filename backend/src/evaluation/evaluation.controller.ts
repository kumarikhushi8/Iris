import { Controller, Post } from "@nestjs/common";
import { CurrentUser, IrisUser } from "../auth/current-user.decorator";
import { EvaluationRunnerService } from "./evaluation-runner.service";

@Controller("evaluation")
export class EvaluationController {
  constructor(private readonly runner: EvaluationRunnerService) {}

  @Post("run")
  run(@CurrentUser() user: IrisUser) {
    return this.runner.run(user.id);
  }
}
