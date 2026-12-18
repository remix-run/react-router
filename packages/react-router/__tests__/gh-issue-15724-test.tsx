import "@testing-library/jest-dom";
import { act, render, screen } from "@testing-library/react";
import * as React from "react";
import { RouterProvider, createMemoryRouter, useFetcher } from "react-router";

import { createDeferred } from "./router/utils/utils";

describe("gh-issue-15724", () => {
  it("runs an effect on fetcher.data when a no-op render lands before the transition", async () => {
    let dfd = createDeferred();
    let router = createMemoryRouter([
      {
        path: "/token",
        loader: () => dfd.promise,
      },
      {
        path: "/",
        Component() {
          let fetcher = useFetcher<{ token: string }>();
          let { load } = fetcher;
          let [seen, setSeen] = React.useState<string | null>(null);

          React.useEffect(() => {
            void load("/token");
          }, [load]);

          React.useEffect(() => {
            setSeen(fetcher.data?.token ?? null);
          }, [fetcher.data]);

          let [, setTick] = React.useState(0);
          React.useEffect(
            () =>
              router.subscribe(() => {
                setTick(1);
                setTick(0);
              }),
            [],
          );

          return <p>{`seen:${seen}`}</p>;
        },
      },
    ]);

    await act(async () => {
      render(<RouterProvider router={router} />);
    });

    await act(async () => {
      dfd.resolve({ token: "abc" });
    });

    expect(screen.getByText("seen:abc")).toBeInTheDocument();
  });
});
