import { describe, it, expect } from "vitest";
import { checkPlaceholders } from "./placeholder-validation";

describe("checkPlaceholders", () => {
  it("passes when token multisets are equal", () => {
    expect(
      checkPlaceholders("Hello, {{name}}!", "¡Hola, {{name}}!"),
    ).toEqual([]);
  });

  it("detects a dropped {{count}}", () => {
    expect(
      checkPlaceholders("{{count}} items left", "artículos restantes"),
    ).toEqual(["{{count}}"]);
  });

  it("detects an added token", () => {
    expect(checkPlaceholders("Save", "Guardar {extra}")).toEqual(["{extra}"]);
  });

  it("counts mixed %s, {name} and <b> tokens independently", () => {
    const source = "Hi %s, click <b>{name}</b> twice: {name}";
    const okTranslation = "Hola %s, haz clic en <b>{name}</b> dos veces: {name}";
    expect(checkPlaceholders(source, okTranslation)).toEqual([]);

    const droppedOne = "Hola %s, haz clic en <b>{name}</b>";
    const broken = checkPlaceholders(source, droppedOne);
    expect(broken).toContain("{name}");
    expect(broken).not.toContain("%s");
    expect(broken).not.toContain("<b>");
  });

  it("detects duplicated placeholders (count mismatch, not just presence)", () => {
    expect(checkPlaceholders("Hello {name}", "Hola {name} {name}")).toEqual([
      "{name}",
    ]);
  });

  it("tolerates ICU plural expressions whose inner text is translated", () => {
    const source = "{count, plural, one {# item} other {# items}}";
    const translation = "{count, plural, one {# artículo} other {# artículos}}";
    expect(checkPlaceholders(source, translation)).toEqual([]);
  });

  it("does not double-count {{token}} as {token}", () => {
    // If {{name}} were also counted as {name}, the translation's ordinary
    // brace usage would create a spurious mismatch.
    expect(checkPlaceholders("Hi {{name}}", "Hola {{name}}")).toEqual([]);
  });

  it("detects printf positional token changes", () => {
    expect(checkPlaceholders("%1$s bought %2$d", "%1$s compró")).toEqual([
      "%2$d",
    ]);
  });

  it("detects a translated HTML tag", () => {
    expect(
      checkPlaceholders("<b>Save</b> now", "<strong>Guardar</strong> ahora"),
    ).toEqual(expect.arrayContaining(["<b>", "</b>", "<strong>", "</strong>"]));
  });

  it("supports extra custom patterns", () => {
    const source = "Press [[KEY]] to continue";
    const translation = "Pulsa para continuar";
    expect(
      checkPlaceholders(source, translation, ["\\[\\[.*?\\]\\]"]),
    ).toEqual(["[[KEY]]"]);
    // Without the custom pattern, [[KEY]] is not treated as a placeholder.
    expect(checkPlaceholders(source, translation)).toEqual([]);
  });
});
