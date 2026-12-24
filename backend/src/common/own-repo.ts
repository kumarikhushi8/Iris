/** Prisma filter: repos this user has connected right now. */
export const ownRepo = (userId: string) => ({ userId, disconnectedAt: null });
