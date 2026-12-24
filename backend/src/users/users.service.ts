import { Injectable } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service";

// Satisfies: FR-1
@Injectable()
export class UsersService {
  /** GitHub id -> Iris id. Neither ever changes, and the site polls every few seconds. */
  private readonly known = new Map<string, string>();

  constructor(private readonly prisma: PrismaService) {}

  /** The Iris id for a GitHub account, creating the user on their first visit. */
  async resolve(params: { githubId: string; name?: string; email?: string }): Promise<string> {
    const cached = this.known.get(params.githubId);
    if (cached) return cached;
    const profile = { name: params.name, email: params.email };
    const user = await this.prisma.user.upsert({
      where: { githubId: params.githubId },
      create: { githubId: params.githubId, ...profile, role: "developer" },
      update: profile,
    });
    this.known.set(params.githubId, user.id);
    return user.id;
  }
}
