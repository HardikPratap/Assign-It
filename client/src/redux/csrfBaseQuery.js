// Fetch from the API rather than reading cookies belonging to another domain.
// Refresh before writes so reloads and token rotation in other tabs work too.
export const withCsrf = (baseQuery) => async (args, api, extraOptions) => {
  const method = (
    typeof args === "string" ? "GET" : args.method || "GET"
  ).toUpperCase();
  const url = typeof args === "string" ? args : args.url;
  // A missing/expired session already satisfies logout. Return success so the
  // UI clears persisted credentials, including if expiry occurs mid-request.
  const logoutResult = (result) =>
    method === "POST" && url === "/user/logout" && result.error?.status === 401
      ? { data: { message: "Already logged out." } }
      : result;
  if (
    !["GET", "HEAD", "OPTIONS"].includes(method) &&
    !["/user/login", "/user/register", "/user/setup-password"].includes(url)
  ) {
    const csrf = await baseQuery("/user/csrf", api, extraOptions);
    if (csrf.error) return logoutResult(csrf);
    const headers = new Headers(args.headers);
    headers.set("X-CSRF-Token", csrf.data.csrfToken);
    return logoutResult(await baseQuery({ ...args, headers }, api, extraOptions));
  }
  return baseQuery(args, api, extraOptions);
};
