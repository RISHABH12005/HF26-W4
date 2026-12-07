import assert from "node:assert/strict";
import {test} from "node:test";
import {parseChatMarkdown} from "../src/lib/ui/chat-markdown.ts";

test("ordered chat lists preserve numbering across interleaved bullets and blank lines",()=>{
  const blocks=parseChatMarkdown("1. First\n\n   - Details\n\n1. Second\n\n3. Third\n\n## Next section\n1. New list");
  const ordered=blocks.filter(b=>b.kind==="list"&&b.ordered);
  assert.deepEqual(ordered.flatMap(b=>b.items.map(i=>i.number)),[1,2,3,1]);
  assert.equal(blocks[1].items[0].indent,1);
});
test("code fences preserve multiline indentation and untrusted HTML as text",()=>{
  const blocks=parseChatMarkdown("## Sample\n\n```ts\nfunction run() {\n  return '<script>';\n}\n```\n\nEnd");
  assert.equal(blocks[1].kind,"code");
  assert.equal(blocks[1].language,"ts");
  assert.equal(blocks[1].text,"function run() {\n  return '<script>';\n}");
  assert.equal(blocks[2].text,"End");
});
test("tables, headings, blockquotes and rules are distinct blocks",()=>{
  const blocks=parseChatMarkdown("Summary\n\n| Check | Result |\n| --- | --- |\n| CI | Pass |\n\n> Evidence is sampled.\n\n---\n\n### Next");
  assert.deepEqual(blocks.map(b=>b.kind),["paragraph","table","quote","rule","heading"]);
  assert.deepEqual(blocks[1].rows,[["CI","Pass"]]);
});
