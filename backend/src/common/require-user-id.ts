import { UnauthorizedException } from "@nestjs/common";

/**
 * Every endpoint that returns or changes a user's data needs to know whose
 * data it is. NOTE: X-User-Id is supplied by the client and is not proof of
 * identity on its own -- see the authentication note in repos.controller.ts.
 */
export function requireUserId(userId: string | undefined): asserts userId is string {
  if (!userId) {
    throw new UnauthorizedException("X-User-Id header is required");
  }
}
