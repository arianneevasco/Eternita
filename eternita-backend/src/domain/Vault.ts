import { Protocol } from "./Protocol";

export interface VaultEntry {
  id: string;
  title: string;
  content: string;
  tags: string[];
  mentionedPeople: string[];
}

export class Vault {
  private entries: VaultEntry[] = [];
  private protocols: Protocol[] = [];
  private isFrozen = false;

  constructor(
    private readonly id: string,
    private readonly ownerId: string
  ) {}

  getOwnerId(): string {
    return this.ownerId;
  }

  addEntry(entry: VaultEntry): void {
    this.ensureNotFrozen();
    this.entries.push(this.copyEntry(entry));
  }

  getEntryCount(): number {
    return this.entries.length;
  }

  getEntriesForOwner(): readonly VaultEntry[] {
    return this.entries.map((entry) => this.copyEntry(entry));
  }

  addProtocol(protocol: Protocol): void {
    this.ensureNotFrozen();
    this.protocols.push(protocol);
  }

  getProtocolForBeneficiary(beneficiaryId: string): Protocol | null {
    return (
      this.protocols.find(
        (protocol) => protocol.beneficiaryId === beneficiaryId
      ) ?? null
    );
  }

  freeze(): void {
    this.isFrozen = true;
  }

  isVaultFrozen(): boolean {
    return this.isFrozen;
  }

  private copyEntry(entry: VaultEntry): VaultEntry {
    return {
      ...entry,
      tags: [...entry.tags],
      mentionedPeople: [...entry.mentionedPeople],
    };
  }

  private ensureNotFrozen(): void {
    if (this.isFrozen) {
      throw new Error("Vault is frozen and cannot be changed");
    }
  }
}