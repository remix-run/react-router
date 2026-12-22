declare module "virtual:react-router/unstable_rsc/routes" {
  import type { unstable_RSCRouteConfig as RSCRouteConfig } from "react-router";

  const routes: RSCRouteConfig;
  export default routes;
}

declare module "virtual:react-router/unstable_rsc/basename" {
  const basename: string;
  export default basename;
}

declare module "virtual:react-router/unstable_rsc/allowed-action-origins" {
  const allowedActionOrigins: string[] | undefined;
  export default allowedActionOrigins;
}

declare module "virtual:react-router/unstable_rsc/server-functions" {
  const serverFunctions: boolean;
  export default serverFunctions;
}

declare module "virtual:react-router/unstable_rsc/ssr" {
  const ssr: boolean;
  export default ssr;
}

declare module "virtual:react-router/unstable_rsc/subresource-integrity" {
  const subResourceIntegrity: Record<string, string> | undefined;
  export default subResourceIntegrity;
}

declare module "virtual:react-router/unstable_rsc/react-router-serve-config" {
  const unstable_reactRouterServeConfig: {
    publicPath: string;
    assetsBuildDirectory: string;
  };
  export default unstable_reactRouterServeConfig;
}

declare module "virtual:react-router/unstable_rsc/route-discovery" {
  const routeDiscovery:
    | {
        mode: "initial";
      }
    | {
        mode: "lazy";
        manifestPath?: string;
      };
  export default routeDiscovery;
}

declare module "virtual:react-router/unstable_rsc/client-version" {
  const clientVersion: string;
  export default clientVersion;
}

declare module "virtual:react-router/unstable_rsc/inject-hmr-runtime" {}
