# IAM setup for the OIDC sign-in

1. Create an OAuth client at your identity provider (Google: "Web application"; add
   `https://<extension-id>.chromiumapp.org/` as an authorized redirect URI).
2. In IAM, add an OpenID Connect identity provider for the issuer
   (Google: `https://accounts.google.com`, audience = the OAuth client ID).
3. Create a role with `iam-role-trust-policy.json` as the trust policy (adjust the
   provider ARN, audience and the users, see below) and `iam-role-policy.json` as the
   permissions policy (bucket and prefix).
4. In the extension's Data source tab choose "Sign in (OIDC) → STS", enter the
   authorization endpoint, client ID and role ARN, then click "Sign in".

For Okta / Entra ID use the tenant's authorization endpoint and replace the
`accounts.google.com:*` condition keys with the provider's host
(e.g. `login.microsoftonline.com/<tenant>/v2.0:aud`).

## Who may assume the role

Always keep the `aud` condition: without it, a token issued to any other application of the same
provider is accepted as well. Then limit the users:

- **Named users**, as in the sample: list the `sub` claim of each one. It identifies the account
  for good. For Google it is the numeric account ID, which is also in the ID token.
- **Everybody in a Google Workspace organization**: set the user type of the OAuth consent screen
  to "Internal". Google then only signs in members of the organization, and the `aud` condition is
  enough, so the `sub` condition can go. Check this setting when you change the project: with
  "External" the same policy lets any Google account in.

Do not rely on `accounts.google.com:email`, such as `*@example.com`. Google and AWS both advise
against it: an address can change hands, and its domain does not prove membership of the
organization. The `hd=example.com` parameter only pre-selects an account and restricts nothing.

AWS also documents `accounts.google.com:google/organization_number` for restricting a role to one
organization. Google does not list that claim for ordinary user sign-ins, so decode one of your ID
tokens before using it; when the claim is missing, the condition denies everybody.
