import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { resolveRole, resolveRoleAs, resolveRoles } from "@/server/services/auth.service";
import type { Role } from "@/types";

const allowedDomain = process.env.ALLOWED_EMAIL_DOMAIN?.trim().toLowerCase() || null;

// The student's own Google Drive: swap documents are uploaded there with the student's own token.
// "drive.file" lets this app see only the files it creates itself, never the rest of their Drive.
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";

// Login proves WHO the person is (Google account). The `jwt` callback then looks the email up
// (staff list -> that role, anyone else -> Student) and keeps role/userId/hostelId in the token,
// so no database query is needed on every request.
export const { handlers, auth, signIn, signOut, unstable_update } = NextAuth({
  providers: [
    Google({
      // Always show Google's account chooser, even if Chrome is already signed in.
      // No "hd" hint on purpose: it can make Google skip the chooser on phones.
      // The real institute-email check is the signIn callback below.
      // `access_type: offline` + `consent` make Google return a refresh token every time, so the
      // Drive token can be renewed later. The scope list must repeat the three basic ones.
      authorization: {
        params: {
          prompt: "select_account consent",
          access_type: "offline",
          scope: `openid email profile ${DRIVE_SCOPE}`,
        },
      },
    }),
  ],
  session: { strategy: "jwt" },
  pages: { signIn: "/login", error: "/login" },
  callbacks: {
    // The real security check: only institute emails may sign in.
    async signIn({ account, profile }) {
      if (account?.provider !== "google") return false;
      const email = profile?.email?.toLowerCase();
      if (!email || profile?.email_verified !== true) return false;

      // A missing domain must never mean "everyone" in production.
      if (!allowedDomain) return process.env.NODE_ENV !== "production";
      return email.endsWith("@" + allowedDomain);
    },

    // `account` exists only at the moment of signing in. Tokens created before roles existed
    // have no role yet, so they are resolved here too.
    async jwt({ token, account, profile, trigger, session }) {
      // The Drive token is kept only in this (server-side) cookie, never in the session the browser sees.
      // src/server/drive-token.ts reads it and renews it when it has expired.
      if (account) {
        token.driveAccessToken = account.access_token;
        token.driveRefreshToken = account.refresh_token;
        token.driveExpiresAt = account.expires_at; // seconds since 1970
        // The student may untick the Drive permission on Google's screen.
        token.driveGranted = account.scope?.includes(DRIVE_SCOPE) ?? false;
      }
      const email = (profile?.email ?? token.email)?.toLowerCase();
      if ((account || !token.roles) && email) {
        // Usually one role. An Admin email that is also a Warden (or another staff email) has two:
        // then no role is set yet and /choose-role asks which one to enter as.
        const roles = await resolveRoles(email);
        token.roles = roles;
        if (roles.length === 1) {
          const resolved = await resolveRole(email);
          token.role = resolved.role;
          token.userId = resolved.userId;
          token.hostelId = resolved.hostelId;
          token.wing = resolved.wing ?? null;
        } else {
          token.role = undefined;
          token.userId = null;
          token.hostelId = null;
          token.wing = null;
        }
      }

      // The chosen role (from the /choose-role page). Only a role this email really has is accepted.
      if (trigger === "update" && email) {
        // `userId` says which post: a warden of two hostels has two Warden posts.
        const asked = (session as { user?: { role?: Role; userId?: string | null } } | undefined)?.user;
        const wanted = asked?.role;
        const picked = wanted && token.roles?.includes(wanted) ? await resolveRoleAs(email, wanted, asked?.userId) : null;
        if (picked) {
          token.role = picked.role;
          token.userId = picked.userId;
          token.hostelId = picked.hostelId;
          token.wing = picked.wing ?? null;
        }
      }
      return token;
    },

    async session({ session, token }) {
      // No role yet = the person has two roles and has not chosen. They are kept on /choose-role until they do
      // (proxy.ts, requireUser and requirePageRole all check rolePending), so the "Student" below gives no access.
      session.user.rolePending = !token.role;
      session.user.roles = (token.roles ?? (token.role ? [token.role] : ["Student"])) as Role[];
      session.user.role = (token.role ?? "Student") as Role;
      session.user.userId = (token.userId as string | null | undefined) ?? null;
      session.user.hostelId = (token.hostelId as string | null | undefined) ?? null;
      session.user.wing = (token.wing as string | null | undefined) ?? null;
      return session;
    },
  },
});
