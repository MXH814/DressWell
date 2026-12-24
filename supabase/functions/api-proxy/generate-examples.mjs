import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../..");
const assetsDir = join(root, "client/src/assets");
const outFile = join(here, "examples.generated.ts");

function dataUri(name) {
  const bytes = readFileSync(join(assetsDir, name + ".webp"));
  return "data:image/webp;base64," + bytes.toString("base64");
}

const examples = {
  items: [
    {
      exampleId: "everyday-denim",
      title: "衬衫和牛仔裤",
      occasion: "日常",
      slots: [
        { position: "top", title: "衬衫", imageUrl: dataUri("shirt") },
        { position: "bottom", title: "牛仔裤", imageUrl: dataUri("jeans") },
        { position: "shoes", title: "运动鞋", imageUrl: dataUri("sneakers") },
      ],
    },
  ],
};

const content = `// Auto-generated from client/src/assets/{shirt,jeans,sneakers}.webp by generate-examples.mjs.
// Do not edit manually.
export const PUBLIC_EXAMPLES = ${JSON.stringify(examples, null, 2)} as const;
`;

writeFileSync(outFile, content, "utf8");
console.log("Generated", outFile, "(" + content.length + " bytes)");
