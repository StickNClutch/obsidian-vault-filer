import { App, TFile, TAbstractFile } from "obsidian";
import { ClassificationResult } from "../llm/types";

export interface MoveReport {
  moved: { file: string; from: string; to: string }[];
  created: string[];
  failed: { file: string; error: string }[];
}

export class FileMover {
  constructor(private app: App) {}

  async moveFiles(
    approved: ClassificationResult[],
    fileMap: Map<string, TFile>
  ): Promise<MoveReport> {
    const report: MoveReport = {
      moved: [],
      created: [],
      failed: [],
    };

    for (const result of approved) {
      const file = fileMap.get(result.file);
      if (!file) {
        report.failed.push({
          file: result.file,
          error: "File not found in vault.",
        });
        continue;
      }

      try {
        // Determine final destination
        let destFolder = result.destination;
        if (
          result.action === "CREATE_AND_MOVE" &&
          result.newFolderName
        ) {
          destFolder = `${destFolder}/${result.newFolderName}`;
        }

        // Ensure folder exists
        const created = await this.ensureFolderExists(destFolder);
        report.created.push(...created);

        // Compute new path, handling collisions
        const newPath = await this.resolveCollision(
          destFolder,
          file.name
        );

        // Move the file
        const oldPath = file.path;
        await this.app.vault.rename(file, newPath);

        report.moved.push({
          file: result.file,
          from: oldPath,
          to: newPath,
        });
      } catch (err) {
        report.failed.push({
          file: result.file,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return report;
  }

  private async ensureFolderExists(path: string): Promise<string[]> {
    const created: string[] = [];
    const parts = path.split("/");
    let current = "";

    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      const existing = this.app.vault.getAbstractFileByPath(current);
      if (!existing) {
        await this.app.vault.createFolder(current);
        created.push(current);
      }
    }

    return created;
  }

  private async resolveCollision(
    folder: string,
    filename: string
  ): Promise<string> {
    let candidate = `${folder}/${filename}`;
    if (!this.app.vault.getAbstractFileByPath(candidate)) {
      return candidate;
    }

    // Extract name and extension
    const dotIdx = filename.lastIndexOf(".");
    const name = dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
    const ext = dotIdx > 0 ? filename.slice(dotIdx) : "";

    let counter = 1;
    while (counter < 100) {
      candidate = `${folder}/${name} (${counter})${ext}`;
      if (!this.app.vault.getAbstractFileByPath(candidate)) {
        return candidate;
      }
      counter++;
    }

    throw new Error(`Too many name collisions for ${filename} in ${folder}.`);
  }
}
