import * as React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { createMemoryRouter, Form, RouterProvider } from "../../index";

describe("A <Form> submission with a target", () => {
  afterEach(cleanup);

  async function submit(
    formProps: React.ComponentProps<typeof Form>,
    buttonProps?: React.ComponentProps<"button">,
  ) {
    let router = createMemoryRouter([
      {
        path: "/",
        element: (
          <Form action="/report" {...formProps}>
            <button type="submit" {...buttonProps}>
              Submit
            </button>
          </Form>
        ),
      },
      { path: "/report", loader: () => null, element: <h1>Report</h1> },
    ]);
    render(<RouterProvider router={router} />);

    // Cancel the event once it has bubbled past React so jsdom does not try to
    // submit the form itself
    let handledByRouter: boolean | undefined;
    let listener = (event: Event) => {
      handledByRouter = event.defaultPrevented;
      event.preventDefault();
    };
    window.addEventListener("submit", listener);
    await act(async () => {
      fireEvent.click(screen.getByText("Submit"));
    });
    window.removeEventListener("submit", listener);

    return { handledByRouter, pathname: router.state.location.pathname };
  }

  it.each([
    ["target", { target: "_blank" }, undefined],
    ["a named target", { target: "preview" }, undefined],
    ["formtarget on the submitter", {}, { formTarget: "_blank" }],
  ])("leaves %s to the browser", async (_, formProps, buttonProps) => {
    expect(await submit(formProps, buttonProps)).toEqual({
      handledByRouter: false,
      pathname: "/",
    });
  });

  it.each([
    ["no target", {}, undefined],
    ["_self", { target: "_self" }, undefined],
    ["_SELF", { target: "_SELF" }, undefined],
    [
      "formtarget=_self over the form target",
      { target: "_blank" },
      { formTarget: "_self" },
    ],
  ])("handles %s in the router", async (_, formProps, buttonProps) => {
    expect(await submit(formProps, buttonProps)).toEqual({
      handledByRouter: true,
      pathname: "/report",
    });
  });

  it("keeps submitting through a fetcher when navigate is false", async () => {
    expect(await submit({ navigate: false, target: "preview" })).toEqual({
      handledByRouter: true,
      pathname: "/",
    });
  });
});
