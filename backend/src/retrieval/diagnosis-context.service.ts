import { Injectable, Logger } from "@nestjs/common";
import { redactSecretsInCode } from "../common/redact-secrets";
import { GithubService } from "../github/github.service";
import { EmbeddingService } from "./embedding.service";
import { StructuralRetrievalService } from "./structural-retrieval.service";

export interface CodeSource {
  installationId: string;
  owner: string;
  repo: string;
  repoDbId: string;
  commitSha: string;
}

// Satisfies: FR-6, FR-9
// Finds the source files a failure is about. Everything it returns has had
// secrets removed, so it is safe to send to an AI provider.
@Injectable()
export class DiagnosisContextService {
  private readonly logger = new Logger(DiagnosisContextService.name);

  constructor(
    private readonly github: GithubService,
    private readonly structural: StructuralRetrievalService,
    private readonly embedding: EmbeddingService,
  ) {}

  async findCode(source: CodeSource, logExcerpt: string): Promise<Array<{ filePath: string; content: string }>> {
    const found: Array<{ filePath: string; content: string }> = [];
    for (const filePath of this.structural.findReferencedFiles(logExcerpt)) {
      const content = await this.github.getFileContent(
        source.installationId, source.owner, source.repo, filePath, source.commitSha,
      );
      if (content) found.push({ filePath, content });
    }
    // Semantic search is the fallback for logs that name no file.
    if (found.length === 0) found.push(...(await this.embedding.retrieveSimilar(source.repoDbId, logExcerpt)));

    this.logger.log(`Using ${found.length} file(s) as context: ${found.map((f) => f.filePath).join(", ") || "(none)"}`);
    return found.map((f) => ({ ...f, content: redactSecretsInCode(f.content) }));
  }
}
