import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { extraPickerButton, ItemToolButtons } from "@/features/trade-document/document-form";

/** UT-PU-01 (purchase FE-PU-001): the shared form's optional second item button. */

const noop = () => undefined;
const primary = { label: "Memo Stock", title: "Pick stones still out on memo", disabled: false, onClick: noop };
const render = (props: Parameters<typeof ItemToolButtons>[0]) => renderToStaticMarkup(createElement(ItemToolButtons, props));
const buttons = (html: string) => html.match(/<button[^>]*>(?:(?!<\/button>).)*<\/button>/g) ?? [];
const darkButtons = (html: string) => buttons(html).filter((b) => b.includes("bg-[#1C252E]"));

describe("UT-PU-01 item tool buttons", () => {
  it("without a second picker: one dark item button and the scan placeholder, as every existing page", () => {
    const html = render({ primary, readOnly: false });
    expect(darkButtons(html)).toHaveLength(1);
    expect(html).toContain('<span title="Pick stones still out on memo"><button type="button"');
    expect(html).toContain('aria-label="Scan to add"');
    expect(html).not.toContain("aria-describedby");
  });

  it("a second picker with a disabled reason: disabled, tooltip and aria-describedby text", () => {
    const html = render({ primary, readOnly: false, secondary: { label: "Purchase Order", hint: "Pick lines", disabledReason: "Purchase Order isn't available yet", onClick: noop } });
    const [first, second] = darkButtons(html);
    expect(darkButtons(html)).toHaveLength(2);
    expect(first).toContain("Memo Stock");
    expect(second).toContain("Purchase Order");
    expect(second).toContain('disabled=""');
    expect(html).toContain(`<span title="Purchase Order isn&#x27;t available yet">`);
    const describedBy = /aria-describedby="([^"]+)"/.exec(second ?? "")?.[1];
    expect(describedBy).toBeTruthy();
    expect(html).toContain(`<span id="${describedBy}" class="sr-only">Purchase Order isn&#x27;t available yet</span>`);
    // Order: first picker, second picker, scan.
    expect(html.indexOf("Memo Stock")).toBeLessThan(html.indexOf("Purchase Order"));
    expect(html.indexOf("Purchase Order")).toBeLessThan(html.indexOf("Scan to add"));
  });

  it("a second picker with its own dialog: enabled with its hint; read-only disables both", () => {
    const secondary = { label: "Purchase Order", hint: "Pick lines from a purchase order", onClick: noop };
    const html = render({ primary, readOnly: false, secondary });
    const second = darkButtons(html)[1] ?? "";
    expect(second).toContain("Purchase Order");
    expect(second).not.toContain('disabled=""');
    expect(html).toContain('<span title="Pick lines from a purchase order">');
    expect(html).not.toContain("aria-describedby");
    const readOnly = render({ primary: { ...primary, disabled: true }, readOnly: true, secondary });
    expect(darkButtons(readOnly).every((b) => b.includes('disabled=""'))).toBe(true);
  });

  it("only purchase and sale configure a second picker (existing pages keep one button)", () => {
    const root = join(process.cwd(), "src");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.tsx?$/.test(name)) files.push(path);
      }
    };
    walk(root);
    const users = files.filter((file) => /secondaryPicker:/.test(readFileSync(file, "utf8"))).map((file) => file.slice(root.length + 1).replaceAll("\\", "/"));
    // sale FE-SL-003: Sale is the second page with two item buttons (From Reserve, then From Stock).
    expect(users.sort()).toEqual(["features/purchase/components/PurchasePage.tsx", "features/sale/components/SalePage.tsx"]);
  });

  it("sale UI rev 2: a middle picker sits between the first and the second, each with its own describedby id", () => {
    const middle = { label: "From Memo Out", hint: "Pick outstanding memo out lines", onClick: noop };
    const secondary = { label: "From Stock", hint: "Pick stones from stock", onClick: noop };
    const html = render({ primary: { ...primary, label: "From Reserve" }, readOnly: false, middle, secondary });
    expect(darkButtons(html).map((b) => /(From \w+(?: \w+)?)<\/button>/.exec(b)?.[1])).toEqual(["From Reserve", "From Memo Out", "From Stock"]);
    expect(html).toContain('<span title="Pick outstanding memo out lines">');
    const disabled = render({ primary, readOnly: false, middle: { ...middle, disabledReason: "Not yet" }, secondary: { ...secondary, disabledReason: "Later" } });
    const ids = [...disabled.matchAll(/aria-describedby="([^"]+)"/g)].map((match) => match[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    expect(darkButtons(render({ primary, readOnly: true, middle, secondary })).slice(1).every((b) => b.includes('disabled=""'))).toBe(true);
  });

  it("only sale configures a middle picker", () => {
    const root = join(process.cwd(), "src");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.tsx?$/.test(name)) files.push(path);
      }
    };
    walk(root);
    const users = files.filter((file) => /middlePicker:/.test(readFileSync(file, "utf8"))).map((file) => file.slice(root.length + 1).replaceAll("\\", "/"));
    expect(users).toEqual(["features/sale/components/SalePage.tsx"]);
  });

  it("extraPickerButton: a blocked picker toasts its reason instead of opening; otherwise it opens", () => {
    const events: string[] = [];
    const picker = { label: "From Memo Out", hint: "h", render: () => null, addedToast: () => "", blockedReason: (v: { customerId: string }) => (v.customerId ? null : "Choose a customer first") };
    let values = { customerId: "" };
    const button = extraPickerButton(picker, () => values, () => events.push("open"), (message) => events.push(`toast:${message}`));
    expect(button).toMatchObject({ label: "From Memo Out", hint: "h", disabledReason: undefined });
    button.onClick();
    values = { customerId: "c1" };
    button.onClick();
    expect(events).toEqual(["toast:Choose a customer first", "open"]);
    const plain = extraPickerButton({ label: "From Stock", hint: "h", render: () => null, addedToast: () => "" }, () => values, () => events.push("open2"), () => events.push("toast"));
    plain.onClick();
    expect(events.at(-1)).toBe("open2");
  });
});
