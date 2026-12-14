export function removePersonAccessRules(policyText: string, handle: string): string | undefined {
  const person = toPolicyIdentifier(handle);
  const blocks = policyText.match(
    /protocol\s+[a-z][a-z0-9_]{0,30}\s*:[\s\S]*?(?=\n\s*protocol\s+[a-z][a-z0-9_]{0,30}\s*:|$)/gi,
  ) ?? [];
  const isPersonBlock = (block: string) =>
    new RegExp(`^protocol\\s+${person}\\s*:`, "i").test(block.trim());
  if (!blocks.some(isPersonBlock)) return policyText;

  const remaining = blocks.filter((block) => !isPersonBlock(block));
  return remaining.length ? remaining.join("\n\n") : undefined;
}

function toPolicyIdentifier(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_]/g, "_")
    .replace(/^[^a-z]+/, "trusted_person").slice(0, 31) || "trusted_person";
}
