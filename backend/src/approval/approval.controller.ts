import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import { CurrentUser, IrisUser } from "../auth/current-user.decorator";
import { ApprovalService } from "./approval.service";

// Every route is scoped to the calling user: a reviewer only ever sees, or
// decides on, fixes for repositories they connected.
@Controller("approvals")
export class ApprovalController {
  constructor(private readonly approvalService: ApprovalService) {}

  @Get()
  list(@CurrentUser() user: IrisUser) {
    return this.approvalService.listPending(user.id);
  }

  @Get(":id")
  getOne(@Param("id") id: string, @CurrentUser() user: IrisUser) {
    return this.approvalService.getOne(id, user.id);
  }

  @Post(":id/approve")
  approve(@Param("id") id: string, @CurrentUser() user: IrisUser) {
    return this.approvalService.approve(id, user.id);
  }

  @Post(":id/reject")
  reject(@Param("id") id: string, @CurrentUser() user: IrisUser) {
    return this.approvalService.reject(id, user.id);
  }

  @Post(":id/request-changes")
  requestChanges(@Param("id") id: string, @CurrentUser() user: IrisUser, @Body("note") note?: unknown) {
    // The note goes into the AI prompt, which has a size limit.
    return this.approvalService.requestChanges(id, user.id, typeof note === "string" ? note.slice(0, 1000) : undefined);
  }
}
