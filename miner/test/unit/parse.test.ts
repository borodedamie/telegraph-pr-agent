import { describe, expect, it } from "vitest";
import { parse } from "../../src/parse.js";

describe("parse", () => {
  it("reads an exact from/to pair", () => {
    expect(parse("What changed in zod from 3.23.8 to 4.0.0?")).toEqual({
      kind: "ok",
      ecosystem: "npm",
      package: "zod",
      fromRequested: "3.23.8",
      toRequested: "4.0.0",
    });
    expect(parse("zod 3.23.8 → 4.0.0")).toMatchObject({ package: "zod", fromRequested: "3.23.8", toRequested: "4.0.0" });
    expect(parse("zod@3.23.8 to zod@4.0.0")).toMatchObject({ package: "zod", fromRequested: "3.23.8" });
    expect(parse("What changed in the npm package zod between v3.23.8 and v4.0.0")).toMatchObject({
      fromRequested: "3.23.8",
      toRequested: "4.0.0",
    });
  });

  it("reads a scoped name", () => {
    expect(parse("Breaking changes upgrading @tanstack/react-query to 5.0.0")).toEqual({
      kind: "ok",
      ecosystem: "npm",
      package: "@tanstack/react-query",
      fromRequested: null,
      toRequested: "5.0.0",
    });
    expect(parse("@babel/core@7.20.0 -> 7.24.0")).toMatchObject({ package: "@babel/core", toRequested: "7.24.0" });
  });

  it("reads ranges and partial versions", () => {
    expect(parse("react 17 to 18")).toMatchObject({ package: "react", fromRequested: "17", toRequested: "18" });
    expect(parse("upgrade express from ^4.18 to 5.x")).toMatchObject({ fromRequested: "^4.18", toRequested: "5.x" });
  });

  it("reads a target-only question", () => {
    expect(parse("What breaks if I upgrade zod to 4.0.0?")).toEqual({
      kind: "ok",
      ecosystem: "npm",
      package: "zod",
      fromRequested: null,
      toRequested: "4.0.0",
    });
    expect(parse("List the 3 breaking changes in zod 4.0.0")).toMatchObject({ package: "zod", toRequested: "4.0.0" });
    expect(parse("5 breaking changes in zod 4.0.0")).toMatchObject({ package: "zod", toRequested: "4.0.0" });
  });

  it("reads a bare major version followed by words like breaking or changes", () => {
    expect(parse("What are the React 19 breaking changes?")).toMatchObject({ kind: "ok", package: "react", toRequested: "19" });
    expect(parse("zod 4 changes")).toMatchObject({ kind: "ok", package: "zod", toRequested: "4" });
    expect(parse("next 15 major changes")).toMatchObject({ kind: "ok", package: "next", toRequested: "15" });
    expect(parse("react 18 to 19 breaking changes")).toMatchObject({ package: "react", fromRequested: "18", toRequested: "19" });
    expect(parse("upgrade react from 18 to 19 breaking changes")).toMatchObject({ fromRequested: "18", toRequested: "19" });
    expect(parse("zod 3 to 4 changes")).toMatchObject({ fromRequested: "3", toRequested: "4" });
  });

  it("reads the target first when the from version comes after it", () => {
    expect(parse("upgrade zod 4.0.0 from 3.23.8")).toMatchObject({ fromRequested: "3.23.8", toRequested: "4.0.0" });
    expect(parse("zod to 4.0.0 from 3.23.8")).toMatchObject({ fromRequested: "3.23.8", toRequested: "4.0.0" });
  });

  it("asks for clarification instead of guessing", () => {
    expect(parse("What changed in React after 18?")).toMatchObject({ kind: "needs_clarification" });
    expect(parse("What changed in the zod package?")).toMatchObject({ kind: "needs_clarification" });
    expect(parse("zod 1.0.0 to 2.0.0 to 3.0.0")).toMatchObject({ kind: "needs_clarification" });
    expect(parse("zod@3.0.0 to yup@1.0.0")).toMatchObject({ kind: "needs_clarification" });
  });

  it("marks questions about something else out of scope", () => {
    expect(parse("What is the weather in Paris?")).toMatchObject({ kind: "out_of_scope" });
  });
});

describe("parse: ecosystem from the question (002 US2, contracts/question-and-answer.md)", () => {
  it.each([
    ["What changed in the PyPI package werkzeug from 2.3.8 to 3.0.6?", "werkzeug", "2.3.8", "3.0.6"],
    ["What changed in werkzeug from 2.3.8 to 3.0.6 on pypi.org?", "werkzeug", "2.3.8", "3.0.6"],
    ["Python package urllib3 1.26.20 → 2.5.0 breaking changes", "urllib3", "1.26.20", "2.5.0"],
    ["What changed in the PyPI package pip from 23.3 to 24.0?", "pip", "23.3", "24.0"],
    ["What changed in the PyPI package Flask_SQLAlchemy from 2.5.1 to 3.1.1?", "flask_sqlalchemy", "2.5.1", "3.1.1"],
  ])("%s → PyPI %s", (question, name, from, to) => {
    expect(parse(question)).toEqual({ kind: "ok", ecosystem: "PyPI", package: name, fromRequested: from, toRequested: to });
  });

  it("keeps PEP 440 spellings so unsupported ones reach the resolver", () => {
    expect(parse("What changed in the PyPI package werkzeug from 2.3.8 to 3.0.0rc1?")).toMatchObject({ toRequested: "3.0.0rc1" });
    expect(parse("What changed in the PyPI package sqlalchemy from 1.4.54 to 2.0.5.post1?")).toMatchObject({ toRequested: "2.0.5.post1" });
    expect(parse("What changed in the PyPI package foo from 1!1.0 to 1!2.0?")).toMatchObject({ fromRequested: "1!1.0", toRequested: "1!2.0" });
  });

  it("treats no marker, or an npm marker, as npm", () => {
    expect(parse("What changed in zod from 3.23.8 to 4.0.0?")).toMatchObject({ ecosystem: "npm", package: "zod" });
    expect(parse("What changed in the npm package zod from 3.23.8 to 4.0.0?")).toMatchObject({ ecosystem: "npm", package: "zod" });
  });

  it("does not read a marker inside a package name", () => {
    expect(parse("What changed in pypi-utils from 1.0.0 to 2.0.0?")).toMatchObject({ ecosystem: "npm", package: "pypi-utils" });
    expect(parse("What changed in the PyPI package npm-check from 1.0 to 2.0?")).toMatchObject({ ecosystem: "PyPI", package: "npm-check" });
  });

  it("asks which one when both are named", () => {
    expect(parse("requests 2.31.0 to 2.32.0 on npm or PyPI?")).toMatchObject({ kind: "needs_clarification" });
  });

  it("rejects names that do not start and end with a letter or digit", () => {
    expect(parse("What changed in the PyPI package flask- from 2.0 to 3.0?")).toMatchObject({ kind: "needs_clarification" });
  });
});

describe("parse: Python tool forms (002 US5, contract tool-form table)", () => {
  // Every row means werkzeug 2.3.8 → 3.0.6; ranges are kept as written for the resolver.
  it.each([
    ["What changed in the PyPI package werkzeug from 2.3.8 to 3.0.6?", "2.3.8", "3.0.6"],
    ['I have werkzeug 2.3.8; what breaks with uv add "werkzeug>=3.0,<3.1"?', "2.3.8", ">=3.0,<3.1"],
    ["poetry add werkzeug@~3.0.6 — we are on 2.3.8, what changes?", "2.3.8", "~3.0.6"],
    ['pyproject.toml has "werkzeug>=2.3,<2.4"; what changes moving to werkzeug==3.0.6?', ">=2.3,<2.4", "==3.0.6"],
    ['pyproject.toml: werkzeug = "~2.3" → upgrading to 3.0.6, what breaks?', "~2.3", "3.0.6"],
    ['uv.lock: name = "werkzeug" version = "2.3.8". What changes in 3.0.6?', "2.3.8", "3.0.6"],
    ["poetry.lock has werkzeug 2.3.8, target 3.0.6", "2.3.8", "3.0.6"],
    ['requirements.txt: werkzeug[watchdog]==2.3.8; python_version >= "3.8" → 3.0.6', "==2.3.8", "3.0.6"],
    ['pip install "werkzeug~=3.0.0" from werkzeug==2.3.8', "==2.3.8", "~=3.0.0"],
    ['Pipfile has werkzeug = "==2.3.8"; pipenv install werkzeug==3.0.6 — what breaks?', "==2.3.8", "==3.0.6"],
    ['Pipfile.lock: "werkzeug": {"version": "==2.3.8"} → 3.0.6', "==2.3.8", "3.0.6"],
    ['pdm add "werkzeug>=3.0.6,<3.1" — pdm.lock has werkzeug 2.3.8', "2.3.8", ">=3.0.6,<3.1"],
    ['[tool.hatch.envs.default] dependencies = ["werkzeug==2.3.8"]; moving to 3.0.6', "==2.3.8", "3.0.6"],
    ['pylock.toml: name = "werkzeug" version = "2.3.8" → werkzeug==3.0.6', "2.3.8", "==3.0.6"],
  ])("%s", (question, from, to) => {
    expect(parse(question)).toEqual({ kind: "ok", ecosystem: "PyPI", package: "werkzeug", fromRequested: from, toRequested: to });
  });

  it.each(["uv", "pip", "poetry", "hatch", "pdm"])("reads the tool name %s as the package when it is the one asked about", (tool) => {
    expect(parse(`What changed in the PyPI package ${tool} from 0.4.0 to 0.5.0?`)).toMatchObject({ ecosystem: "PyPI", package: tool });
  });

  it("keeps npm questions about packages named like Python tools on npm", () => {
    expect(parse("What changed in poetry from 1.0.0 to 2.0.0?")).toMatchObject({ ecosystem: "npm", package: "poetry" });
    expect(parse("What changed in uv from 1.0.0 to 2.0.0?")).toMatchObject({ ecosystem: "npm", package: "uv" });
  });

  it("answers out_of_scope for conda and for sources that are not PyPI", () => {
    expect(parse("conda install werkzeug=3.0.6, we have 2.3.8")).toMatchObject({ kind: "out_of_scope", reason: expect.stringContaining("conda") });
    expect(parse('pip install "werkzeug @ git+https://github.com/pallets/werkzeug" from 2.3.8')).toMatchObject({ kind: "out_of_scope" });
    expect(parse("pip install --index-url https://pypi.example.com/simple werkzeug==3.0.6")).toMatchObject({ kind: "out_of_scope" });
  });

  it("asks which ecosystem when a Python file and an npm one are both named", () => {
    expect(parse("package.json and pyproject.toml both pin werkzeug 2.3.8; what changes in 3.0.6?")).toMatchObject({ kind: "needs_clarification" });
  });

  it("asks for clarification when two different packages are named", () => {
    expect(parse('uv add "flask>=3" — we have werkzeug 2.3.8')).toMatchObject({ kind: "needs_clarification" });
  });

  const WERKZEUG_UP = (from: string, to: string) => ({ kind: "ok", ecosystem: "PyPI", package: "werkzeug", fromRequested: from, toRequested: to });

  it("does not read the Python interpreter as a package", () => {
    expect(parse('pyproject.toml [tool.poetry.dependencies]\npython = "^3.10"\nwerkzeug = "~2.3"\nupgrading werkzeug to 3.0.6')).toEqual(WERKZEUG_UP("~2.3", "3.0.6"));
    expect(parse("requirements.txt pins werkzeug==2.3.8 and we run python >= 3.10; what changes in 3.0.6?")).toEqual(WERKZEUG_UP("==2.3.8", "3.0.6"));
  });

  it("reads a pasted pyproject snippet as PyPI without the file name", () => {
    expect(parse('[project]\nrequires-python = ">=3.9"\ndependencies = ["werkzeug>=2.3,<2.4"]\nwhat changes in werkzeug 3.0.6?')).toEqual(WERKZEUG_UP(">=2.3,<2.4", "3.0.6"));
  });

  it("ignores the other packages of a pasted lockfile or dependency list", () => {
    const lock = 'uv.lock:\n[[package]]\nname = "flask"\nversion = "2.3.3"\n[[package]]\nname = "werkzeug"\nversion = "2.3.8"\n';
    expect(parse(`${lock}What changes in werkzeug 3.0.6?`)).toEqual(WERKZEUG_UP("2.3.8", "3.0.6"));
    expect(parse(`${lock}upgrade to werkzeug==3.0.6`)).toEqual(WERKZEUG_UP("2.3.8", "==3.0.6"));
    expect(parse('pyproject.toml werkzeug = "^2.3" flask = "^2.0" upgrading werkzeug to 3.0.6')).toEqual(WERKZEUG_UP("^2.3", "3.0.6"));
  });

  it("counts the same version stated twice once", () => {
    expect(parse("requirements.txt: werkzeug==2.3.8 (we are on 2.3.8) → 3.0.6")).toEqual(WERKZEUG_UP("==2.3.8", "3.0.6"));
    expect(parse('poetry.lock: name = "werkzeug" version = "2.3.8" — what changes from werkzeug 2.3.8 to 3.0.6?')).toEqual(WERKZEUG_UP("2.3.8", "3.0.6"));
  });

  it("keeps the npm form name@version on npm for packages named like Python tools", () => {
    expect(parse("What changed in uv@1.0.0 to 2.0.0?")).toMatchObject({ ecosystem: "npm", package: "uv" });
    expect(parse("What changed in poetry@1.0.0 to 2.0.0?")).toMatchObject({ ecosystem: "npm", package: "poetry" });
  });
});
