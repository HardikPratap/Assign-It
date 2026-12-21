import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";
import { withCsrf } from "../csrfBaseQuery";

const baseUrl = import.meta.env.VITE_APP_BASE_URL;
if (!baseUrl) {
  throw new Error("Missing required environment variable: VITE_APP_BASE_URL");
}
const API_URL = baseUrl.replace(/\/$/, "") + "/api";
// const API_URL = "http://localhost:8800/api";

const baseQuery = withCsrf(fetchBaseQuery({
  baseUrl: API_URL,
  credentials: "include",
}));

export const apiSlice = createApi({
  baseQuery,
  tagTypes: [],
  endpoints: (builder) => ({}),
});
