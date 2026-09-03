// Convex auth configuration for WorkOS AuthKit
// https://docs.convex.dev/auth/authkit

const defaultClientId = "client_01KAGX2D64TMX8M8K554JYENQ3";
const mobileClientId = "client_01M1M54E7C01WGKXZ8826XSW7V";
const jwksUrl = `https://api.workos.com/sso/jwks/${defaultClientId}`;

export default {
  providers: [
    // Provider for standard WorkOS API issuer
    {
      type: "customJwt",
      issuer: "https://api.workos.com/",
      algorithm: "RS256",
      applicationID: defaultClientId,
      jwks: jwksUrl,
    },
    {
      type: "customJwt",
      issuer: "https://api.workos.com/",
      algorithm: "RS256",
      applicationID: mobileClientId,
      jwks: jwksUrl,
    },
    // AuthKit applications in one environment share this application-specific issuer.
    {
      type: "customJwt",
      issuer: `https://api.workos.com/user_management/${defaultClientId}`,
      algorithm: "RS256",
      jwks: jwksUrl,
    },
  ],
};
