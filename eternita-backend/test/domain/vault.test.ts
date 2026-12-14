import { describe, expect, it } from "@jest/globals";
import { Vault, type VaultEntry } from "../../src/domain/Vault";

describe("Vault", () => {
  it("stores entries without applying access-policy decisions", () => {
    const vault = new Vault("vault-1", "owner-1");
    const healthEntry: VaultEntry = {
      id: "entry-1",
      title: "Health notes",
      content: "Private details",
      tags: ["health"],
      mentionedPeople: [],
    };

    vault.addEntry(healthEntry);

    expect(vault.getEntriesForOwner()).toEqual([healthEntry]);
  });

  it("keeps stored entries encapsulated from input and returned mutations", () => {
    const vault = new Vault("vault-1", "owner-1");
    const input: VaultEntry = {
      id: "entry-1",
      title: "Family",
      content: "Original content",
      tags: ["family"],
      mentionedPeople: ["Alex"],
    };

    vault.addEntry(input);
    input.tags.push("health");
    input.mentionedPeople.push("Jordan");

    const returned = vault.getEntriesForOwner()[0];
    returned.tags.push("changed");
    returned.mentionedPeople.push("changed");

    expect(vault.getEntriesForOwner()).toEqual([{
      id: "entry-1",
      title: "Family",
      content: "Original content",
      tags: ["family"],
      mentionedPeople: ["Alex"],
    }]);
  });
});
