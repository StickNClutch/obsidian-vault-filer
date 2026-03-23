import { App, PluginSettingTab, Setting, requestUrl } from "obsidian";
import type VaultFilerPlugin from "./main";

export interface VaultFilerSettings {
  llmProvider: "anthropic" | "ollama";
  anthropicApiKey: string;
  anthropicModel: string;
  ollamaBaseUrl: string;
  ollamaModel: string;
  inboxFolder: string;
  skillFilePath: string;
  indexStructurePath: string;
  unfiledFolder: string;
  confidenceThreshold: number;
  maxConcurrentRequests: number;
  maxTokens: number;
}

export const DEFAULT_SETTINGS: VaultFilerSettings = {
  llmProvider: "anthropic",
  anthropicApiKey: "",
  anthropicModel: "claude-sonnet-4-20250514",
  ollamaBaseUrl: "http://localhost:11434",
  ollamaModel: "",
  inboxFolder: "99 Inbox/99.04 sort",
  skillFilePath: "",
  indexStructurePath: "",
  unfiledFolder: "99 Inbox/99.04 sort",
  confidenceThreshold: 0.7,
  maxConcurrentRequests: 3,
  maxTokens: 4096,
};

export class VaultFilerSettingTab extends PluginSettingTab {
  plugin: VaultFilerPlugin;

  constructor(app: App, plugin: VaultFilerPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl("h2", { text: "Vault Filer Settings" });

    // --- LLM Provider ---
    containerEl.createEl("h3", { text: "LLM Provider" });

    new Setting(containerEl)
      .setName("Provider")
      .setDesc("Choose which LLM to use for classification.")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("anthropic", "Anthropic Claude")
          .addOption("ollama", "Ollama (local)")
          .setValue(this.plugin.settings.llmProvider)
          .onChange(async (value: string) => {
            this.plugin.settings.llmProvider = value as "anthropic" | "ollama";
            await this.plugin.saveSettings();
            this.display(); // re-render to show/hide provider-specific fields
          })
      );

    if (this.plugin.settings.llmProvider === "anthropic") {
      this.renderAnthropicSettings(containerEl);
    } else {
      this.renderOllamaSettings(containerEl);
    }

    // --- Vault Paths ---
    containerEl.createEl("h3", { text: "Vault Paths" });

    new Setting(containerEl)
      .setName("Inbox folder")
      .setDesc("Vault-relative path to the folder to scan for unclassified files.")
      .addText((text) =>
        text
          .setPlaceholder("99 Inbox/99.04 sort")
          .setValue(this.plugin.settings.inboxFolder)
          .onChange(async (value) => {
            this.plugin.settings.inboxFolder = value.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("SKILL.md path")
      .setDesc("Vault-relative path to the filing rules document.")
      .addText((text) =>
        text
          .setPlaceholder("00 Meta/SKILL.md")
          .setValue(this.plugin.settings.skillFilePath)
          .onChange(async (value) => {
            this.plugin.settings.skillFilePath = value.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Index Structure path")
      .setDesc("Vault-relative path to the vault taxonomy document.")
      .addText((text) =>
        text
          .setPlaceholder("00 Meta/Index Structure.md")
          .setValue(this.plugin.settings.indexStructurePath)
          .onChange(async (value) => {
            this.plugin.settings.indexStructurePath = value.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Unfiled folder")
      .setDesc("Where low-confidence files stay when below the threshold.")
      .addText((text) =>
        text
          .setPlaceholder("99 Inbox/99.04 sort")
          .setValue(this.plugin.settings.unfiledFolder)
          .onChange(async (value) => {
            this.plugin.settings.unfiledFolder = value.trim();
            await this.plugin.saveSettings();
          })
      );

    // --- Classification ---
    containerEl.createEl("h3", { text: "Classification" });

    new Setting(containerEl)
      .setName("Confidence threshold")
      .setDesc(
        `Files below this confidence are routed to the unfiled folder. Currently: ${Math.round(this.plugin.settings.confidenceThreshold * 100)}%`
      )
      .addSlider((slider) =>
        slider
          .setLimits(0, 1, 0.05)
          .setValue(this.plugin.settings.confidenceThreshold)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.confidenceThreshold = value;
            await this.plugin.saveSettings();
            this.display();
          })
      );

    new Setting(containerEl)
      .setName("Max concurrent requests")
      .setDesc("Number of batches to send to the LLM in parallel.")
      .addDropdown((dropdown) => {
        for (let i = 1; i <= 5; i++) {
          dropdown.addOption(String(i), String(i));
        }
        dropdown
          .setValue(String(this.plugin.settings.maxConcurrentRequests))
          .onChange(async (value) => {
            this.plugin.settings.maxConcurrentRequests = parseInt(value);
            await this.plugin.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("Max response tokens")
      .setDesc("Maximum tokens for LLM responses. Increase for large batches.")
      .addText((text) =>
        text
          .setPlaceholder("4096")
          .setValue(String(this.plugin.settings.maxTokens))
          .onChange(async (value) => {
            const parsed = parseInt(value);
            if (!isNaN(parsed) && parsed > 0) {
              this.plugin.settings.maxTokens = parsed;
              await this.plugin.saveSettings();
            }
          })
      );
  }

  private renderAnthropicSettings(containerEl: HTMLElement): void {
    new Setting(containerEl)
      .setName("API key")
      .setDesc("Your Anthropic API key.")
      .addText((text) => {
        text.inputEl.type = "password";
        text
          .setPlaceholder("sk-ant-...")
          .setValue(this.plugin.settings.anthropicApiKey)
          .onChange(async (value) => {
            this.plugin.settings.anthropicApiKey = value.trim();
            await this.plugin.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("Model")
      .setDesc("Which Claude model to use.")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("claude-sonnet-4-20250514", "Claude Sonnet 4")
          .addOption("claude-opus-4-0-20250514", "Claude Opus 4")
          .addOption("claude-haiku-4-5-20250514", "Claude Haiku 4.5")
          .setValue(this.plugin.settings.anthropicModel)
          .onChange(async (value) => {
            this.plugin.settings.anthropicModel = value;
            await this.plugin.saveSettings();
          })
      );
  }

  private renderOllamaSettings(containerEl: HTMLElement): void {
    new Setting(containerEl)
      .setName("Ollama URL")
      .setDesc("Base URL for your Ollama instance.")
      .addText((text) =>
        text
          .setPlaceholder("http://localhost:11434")
          .setValue(this.plugin.settings.ollamaBaseUrl)
          .onChange(async (value) => {
            this.plugin.settings.ollamaBaseUrl = value.trim();
            await this.plugin.saveSettings();
          })
      );

    const modelSetting = new Setting(containerEl)
      .setName("Model")
      .setDesc("Select an Ollama model. Click refresh to fetch available models.")
      .addDropdown((dropdown) => {
        if (this.plugin.settings.ollamaModel) {
          dropdown.addOption(
            this.plugin.settings.ollamaModel,
            this.plugin.settings.ollamaModel
          );
        }
        dropdown
          .setValue(this.plugin.settings.ollamaModel)
          .onChange(async (value) => {
            this.plugin.settings.ollamaModel = value;
            await this.plugin.saveSettings();
          });
      })
      .addButton((button) =>
        button.setButtonText("Refresh").onClick(async () => {
          try {
            const response = await requestUrl({
              url: `${this.plugin.settings.ollamaBaseUrl}/api/tags`,
              method: "GET",
            });
            const models: string[] = response.json.models.map(
              (m: { name: string }) => m.name
            );
            // Re-render the dropdown with fetched models
            const dropdownEl = modelSetting.controlEl.querySelector("select");
            if (dropdownEl) {
              dropdownEl.innerHTML = "";
              for (const model of models) {
                const opt = dropdownEl.createEl("option", {
                  value: model,
                  text: model,
                });
                if (model === this.plugin.settings.ollamaModel) {
                  opt.selected = true;
                }
              }
              if (models.length > 0 && !this.plugin.settings.ollamaModel) {
                this.plugin.settings.ollamaModel = models[0];
                await this.plugin.saveSettings();
              }
            }
          } catch {
            // Show inline error
            const desc = modelSetting.descEl;
            desc.setText(
              `Could not reach Ollama at ${this.plugin.settings.ollamaBaseUrl}. Is it running?`
            );
            desc.style.color = "var(--text-error)";
          }
        })
      );
  }
}
