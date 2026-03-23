import { Notice, Plugin } from "obsidian";
import {
  VaultFilerSettings,
  DEFAULT_SETTINGS,
  VaultFilerSettingTab,
} from "./settings";
import { Classifier } from "./filer/classifier";
import { FileMover } from "./filer/mover";
import { FilingModal } from "./ui/filing-modal";

export default class VaultFilerPlugin extends Plugin {
  settings: VaultFilerSettings = DEFAULT_SETTINGS;

  async onload(): Promise<void> {
    await this.loadSettings();

    this.addSettingTab(new VaultFilerSettingTab(this.app, this));

    this.addCommand({
      id: "classify-inbox",
      name: "Classify and file inbox",
      callback: () => this.runClassification(),
    });
  }

  async loadSettings(): Promise<void> {
    this.settings = Object.assign(
      {},
      DEFAULT_SETTINGS,
      await this.loadData()
    );
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  private async runClassification(): Promise<void> {
    // Validate minimum config
    if (!this.settings.skillFilePath) {
      new Notice("Vault Filer: SKILL.md path not configured. Open settings.");
      return;
    }
    if (!this.settings.indexStructurePath) {
      new Notice(
        "Vault Filer: Index Structure path not configured. Open settings."
      );
      return;
    }
    if (
      this.settings.llmProvider === "anthropic" &&
      !this.settings.anthropicApiKey
    ) {
      new Notice("Vault Filer: Anthropic API key not set. Open settings.");
      return;
    }
    if (
      this.settings.llmProvider === "ollama" &&
      !this.settings.ollamaModel
    ) {
      new Notice("Vault Filer: No Ollama model selected. Open settings.");
      return;
    }

    const notice = new Notice("Vault Filer: Classifying files...", 0);

    try {
      const classifier = new Classifier(this.app, this.settings);
      const { results, fileMap } = await classifier.classifyInbox();

      notice.hide();

      if (results.length === 0) {
        new Notice("Vault Filer: No files found in inbox.");
        return;
      }

      new FilingModal(
        this.app,
        results,
        fileMap,
        this.settings.confidenceThreshold,
        async (approved) => {
          const mover = new FileMover(this.app);
          const report = await mover.moveFiles(approved, fileMap);

          const parts: string[] = [];
          if (report.moved.length > 0) {
            parts.push(`${report.moved.length} moved`);
          }
          if (report.created.length > 0) {
            parts.push(`${report.created.length} folders created`);
          }
          if (report.failed.length > 0) {
            parts.push(`${report.failed.length} failed`);
          }

          new Notice(`Vault Filer: ${parts.join(", ")}.`);

          if (report.failed.length > 0) {
            console.error(
              "Vault Filer move failures:",
              report.failed
            );
          }
        }
      ).open();
    } catch (err) {
      notice.hide();
      const message =
        err instanceof Error ? err.message : String(err);
      new Notice(`Vault Filer error: ${message}`);
      console.error("Vault Filer:", err);
    }
  }
}
