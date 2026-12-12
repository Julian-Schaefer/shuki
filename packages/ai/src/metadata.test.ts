import { describe, expect, it } from "vitest";
import { parseMetadata } from "./metadata";

describe("parseMetadata", () => {
  it("reads the object out of fenced or chatty answers", () => {
    const answer =
      'Here you go:\n```json\n{"title": "Sparse Experts", "authors": ["Jane Doe"], "year": 2024}\n```';
    expect(parseMetadata(answer)).toEqual({
      title: "Sparse Experts",
      authors: ["Jane Doe"],
      year: 2024,
    });
  });

  it("drops invalid fields instead of failing", () => {
    expect(parseMetadata('{"title": "", "authors": "Jane", "year": "soon"}')).toEqual({
      title: null,
      authors: [],
      year: null,
    });
    expect(parseMetadata("no json here")).toBeNull();
  });
});
