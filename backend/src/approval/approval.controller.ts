import { Controller, Get, Headers, Param, Post } from "@nestjs/common";
import { requireUserId } from "../common/require-user-id";
import { ApprovalService } from "./approval.service";

// Every route is scoped to the calling user: a reviewer only ever sees, or
// decides on, fixes for repositories they connected.
@Controller("approvals")
export class ApprovalController {
  constructor(private readonly approvalService: ApprovalService) {}

  @Get()
  list(@Headers("x-user-id") userId: string) {
    requireUserId(userId);
    return this.approvalService.listPending(userId);
  }

  @Get(":id")
  getOne(@Param("id") id: string, @Headers("x-user-id") userId: string) {
    requireUserId(userId);
    return this.approvalService.getOne(id, userId);
  }

  @Post(":id/approve")
  approve(@Param("id") id: string, @Headers("x-user-id") userId: string) {
    requireUserId(userId);
    return this.approvalService.approve(id, userId);
  }

  @Post(":id/reject")
  reject(@Param("id") id: string, @Headers("x-user-id") userId: string) {
    requireUserId(userId);
    return this.approvalService.reject(id, userId);
  }

  @Post(":id/request-changes")
  requestChanges(@Param("id") id: string, @Headers("x-user-id") userId: string) {
    requireUserId(userId);
    return this.approvalService.requestChanges(id, userId);
  }
}
