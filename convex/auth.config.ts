export default {
  providers: [
    {
      // Clerk issues the JWT that Convex validates. CLERK_JWT_ISSUER_DOMAIN is
      // set as a Convex environment variable, not committed.
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN,
      applicationID: "convex",
    },
  ],
};
