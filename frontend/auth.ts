import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";

export const { handlers, signIn, signOut, auth } = NextAuth({
  providers: [
    GitHub({
      clientId: process.env.AUTH_GITHUB_ID,
      clientSecret: process.env.AUTH_GITHUB_SECRET,
    }),
  ],
  pages: {
    signIn: "/auth/signin",
  },
  callbacks: {
    async jwt({ token, profile }) {
      if (profile) {
        token.githubId = String(profile.id);
        token.login = String(profile.login);
      }
      return token;
    },
    async session({ session, token }) {
      session.githubId = token.githubId;
      session.login = token.login;
      return session;
    },
  },
});

