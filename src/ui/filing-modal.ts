import { App, Modal, TFile, Setting } from "obsidian";
import { ClassificationResult } from "../llm/types";

interface RowState {
  result: ClassificationResult;
  approved: boolean;
  editedDestination: string | null;
}

export class FilingModal extends Modal {
  private rows: RowState[];
  private onConfirm: (approved: ClassificationResult[]) => Promise<void>;
  private files: Map<string, TFile>;
  private confidenceThreshold: number;

  constructor(
    app: App,
    results: ClassificationResult[],
    files: Map<string, TFile>,
    confidenceThreshold: number,
    onConfirm: (approved: ClassificationResult[]) => Promise<void>
  ) {
    super(app);
    this.files = files;
    this.confidenceThreshold = confidenceThreshold;
    this.onConfirm = onConfirm;

    // Sort: group by destination, UNCATEGORISED at bottom
    const sorted = [...results].sort((a, b) => {
      if (a.action === "UNCATEGORISED" && b.action !== "UNCATEGORISED") return 1;
      if (a.action !== "UNCATEGORISED" && b.action === "UNCATEGORISED") return -1;
      return a.destination.localeCompare(b.destination);
    });

    this.rows = sorted.map((r) => ({
      result: r,
      approved:
        r.action !== "UNCATEGORISED" &&
        r.confidence >= this.confidenceThreshold,
      editedDestination: null,
    }));
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("vault-filer-modal");

    this.renderHeader(contentEl);
    this.renderFileList(contentEl);
    this.renderFooter(contentEl);
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private renderHeader(container: HTMLElement): void {
    const header = container.createDiv({ cls: "vault-filer-header" });
    header.createEl("h2", { text: "Vault Filer — Review Classifications" });

    const highConf = this.rows.filter(
      (r) =>
        r.result.action !== "UNCATEGORISED" &&
        r.result.confidence >= this.confidenceThreshold
    ).length;
    const uncategorised = this.rows.filter(
      (r) => r.result.action === "UNCATEGORISED"
    ).length;
    const needReview = this.rows.length - highConf - uncategorised;

    header.createEl("p", {
      text: `${this.rows.length} files classified. ${highConf} high-confidence, ${needReview} need review, ${uncategorised} uncategorised.`,
      cls: "vault-filer-summary",
    });

    const actions = header.createDiv({ cls: "vault-filer-bulk-actions" });

    const approveAllBtn = actions.createEl("button", {
      text: "Approve All",
      cls: "mod-cta",
    });
    approveAllBtn.addEventListener("click", () => {
      this.rows.forEach((r) => (r.approved = true));
      this.refreshList();
    });

    const approveHighBtn = actions.createEl("button", {
      text: "Approve High-Confidence",
    });
    approveHighBtn.addEventListener("click", () => {
      this.rows.forEach((r) => {
        r.approved =
          r.result.action !== "UNCATEGORISED" &&
          r.result.confidence >= this.confidenceThreshold;
      });
      this.refreshList();
    });

    const clearBtn = actions.createEl("button", { text: "Clear All" });
    clearBtn.addEventListener("click", () => {
      this.rows.forEach((r) => (r.approved = false));
      this.refreshList();
    });
  }

  private listContainer: HTMLElement | null = null;

  private renderFileList(container: HTMLElement): void {
    this.listContainer = container.createDiv({ cls: "vault-filer-list" });
    this.refreshList();
  }

  private refreshList(): void {
    if (!this.listContainer) return;
    this.listContainer.empty();

    for (const row of this.rows) {
      this.renderRow(this.listContainer, row);
    }

    this.updateFooterCount();
  }

  private renderRow(container: HTMLElement, row: RowState): void {
    const el = container.createDiv({ cls: "vault-filer-row" });
    const r = row.result;

    // Main row content
    const main = el.createDiv({ cls: "vault-filer-row-main" });

    // Checkbox
    const checkbox = main.createEl("input", { type: "checkbox" });
    checkbox.checked = row.approved;
    checkbox.addEventListener("change", () => {
      row.approved = checkbox.checked;
      this.updateFooterCount();
    });

    // File info
    const info = main.createDiv({ cls: "vault-filer-row-info" });

    const fileRow = info.createDiv({ cls: "vault-filer-row-file" });
    fileRow.createSpan({ text: r.file, cls: "vault-filer-filename" });
    fileRow.createSpan({ text: " → ", cls: "vault-filer-arrow" });

    // Editable destination
    const destSpan = fileRow.createSpan({
      text: row.editedDestination ?? r.destination,
      cls: "vault-filer-destination",
    });
    destSpan.addEventListener("click", () => {
      this.makeDestinationEditable(destSpan, row);
    });

    // Badges
    const badges = main.createDiv({ cls: "vault-filer-badges" });

    const confPercent = Math.round(r.confidence * 100);
    const confClass =
      r.confidence >= 0.9
        ? "vault-filer-confidence-high"
        : r.confidence >= 0.7
          ? "vault-filer-confidence-medium"
          : "vault-filer-confidence-low";
    badges.createSpan({
      text: `${confPercent}%`,
      cls: `vault-filer-badge ${confClass}`,
    });

    const actionLabel =
      r.action === "CREATE_AND_MOVE"
        ? "CREATE"
        : r.action === "UNCATEGORISED"
          ? "UNFILED"
          : "MOVE";
    const actionClass =
      r.action === "UNCATEGORISED"
        ? "vault-filer-action-unfiled"
        : r.action === "CREATE_AND_MOVE"
          ? "vault-filer-action-create"
          : "vault-filer-action-move";
    badges.createSpan({
      text: actionLabel,
      cls: `vault-filer-badge ${actionClass}`,
    });

    // Expandable reasoning
    const reasoningEl = el.createDiv({ cls: "vault-filer-reasoning" });
    reasoningEl.createSpan({ text: r.reasoning });
    reasoningEl.style.display = "none";

    const toggleReasoning = info.createSpan({
      text: "show reasoning",
      cls: "vault-filer-reasoning-toggle",
    });
    toggleReasoning.addEventListener("click", () => {
      const visible = reasoningEl.style.display !== "none";
      reasoningEl.style.display = visible ? "none" : "block";
      toggleReasoning.textContent = visible ? "show reasoning" : "hide reasoning";
    });
  }

  private makeDestinationEditable(
    span: HTMLSpanElement,
    row: RowState
  ): void {
    const current = row.editedDestination ?? row.result.destination;
    const input = document.createElement("input");
    input.type = "text";
    input.value = current;
    input.className = "vault-filer-destination-input";

    const finish = () => {
      const newVal = input.value.trim();
      row.editedDestination = newVal !== row.result.destination ? newVal : null;
      span.textContent = newVal || row.result.destination;
      if (input.parentNode) {
        input.parentNode.replaceChild(span, input);
      }
    };

    input.addEventListener("blur", finish);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        finish();
      }
      if (e.key === "Escape") {
        span.textContent = row.editedDestination ?? row.result.destination;
        if (input.parentNode) {
          input.parentNode.replaceChild(span, input);
        }
      }
    });

    if (span.parentNode) {
      span.parentNode.replaceChild(input, span);
    }
    input.focus();
    input.select();
  }

  private footerCount: HTMLElement | null = null;

  private renderFooter(container: HTMLElement): void {
    const footer = container.createDiv({ cls: "vault-filer-footer" });

    this.footerCount = footer.createSpan({ cls: "vault-filer-count" });
    this.updateFooterCount();

    const btnGroup = footer.createDiv({ cls: "vault-filer-footer-buttons" });

    const cancelBtn = btnGroup.createEl("button", { text: "Cancel" });
    cancelBtn.addEventListener("click", () => this.close());

    const confirmBtn = btnGroup.createEl("button", {
      text: "Confirm & Move",
      cls: "mod-cta",
    });
    confirmBtn.addEventListener("click", async () => {
      const approved = this.rows
        .filter((r) => r.approved)
        .map((r) => {
          const result = { ...r.result };
          if (r.editedDestination) {
            result.destination = r.editedDestination;
            result.action = "MOVE";
          }
          return result;
        });

      if (approved.length === 0) {
        this.close();
        return;
      }

      // Show loading state
      confirmBtn.textContent = "Moving files...";
      confirmBtn.disabled = true;
      cancelBtn.disabled = true;

      try {
        await this.onConfirm(approved);
      } finally {
        this.close();
      }
    });
  }

  private updateFooterCount(): void {
    if (!this.footerCount) return;
    const count = this.rows.filter((r) => r.approved).length;
    this.footerCount.textContent = `${count} of ${this.rows.length} files selected`;
  }
}
