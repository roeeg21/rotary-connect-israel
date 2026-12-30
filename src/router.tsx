import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { routeTree } from "./routeTree.gen";

// A fresh value per page view lets the browser run only the scripts this server wrote.
const getSsrOptions = createIsomorphicFn().server(() => ({
  nonce: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))),
}));

export const getRouter = () => {
  const queryClient = new QueryClient();

  const ssr = getSsrOptions();
  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    ...(ssr && { ssr }),
  });

  return router;
};
