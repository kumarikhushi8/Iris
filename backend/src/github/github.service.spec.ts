import { GithubService } from "./github.service";

const git = { getCommit: jest.fn(), getTree: jest.fn(), createTree: jest.fn(), createCommit: jest.fn(), createRef: jest.fn(), updateRef: jest.fn() };
const pulls = { list: jest.fn(), create: jest.fn() };
const repos = { getCollaboratorPermissionLevel: jest.fn() };
const apps = { listReposAccessibleToInstallation: jest.fn() };
const paginate = jest.fn();
jest.mock("@octokit/rest", () => ({ Octokit: jest.fn(() => ({ paginate, rest: { git, pulls, repos, apps } })) }));
jest.mock("@octokit/auth-app", () => ({ createAppAuth: () => async () => ({ token: "t" }) }));

const service = new GithubService({ get: (k: string) => ({ GITHUB_APP_ID: "1", GITHUB_APP_PRIVATE_KEY: "key" })[k] } as any);

beforeEach(() => {
  jest.resetAllMocks();
  const { Octokit } = jest.requireMock("@octokit/rest");
  Octokit.mockImplementation(() => ({ paginate, rest: { git, pulls, repos, apps } }));
  git.getCommit.mockResolvedValue({ data: { tree: { sha: "base-tree" } } });
  git.getTree.mockResolvedValue({ data: { tree: [{ path: "run.sh", mode: "100755" }] } });
  git.createTree.mockResolvedValue({ data: { sha: "new-tree" } });
  git.createCommit.mockResolvedValue({ data: { sha: "new-commit" } });
});

describe("commitFix", () => {
  const commit = () => service.commitFix("1", "me", "app", "base", "iris-fix-1", "msg", [
    { path: "run.sh", content: "a" }, { path: "new.js", content: "b" }, { path: "old.js", content: null },
  ]);

  it("puts every file in one commit, keeping file modes", async () => {
    await commit();
    expect(git.createTree.mock.calls[0][0]).toMatchObject({
      base_tree: "base-tree",
      tree: [
        { path: "run.sh", mode: "100755", type: "blob", content: "a" },
        { path: "new.js", mode: "100644", type: "blob", content: "b" },
        { path: "old.js", mode: "100644", type: "blob", sha: null },
      ],
    });
    expect(git.createRef.mock.calls[0][0]).toMatchObject({ ref: "refs/heads/iris-fix-1", sha: "new-commit" });
  });

  it("reuses the branch a failed earlier try left behind", async () => {
    git.createRef.mockRejectedValue(Object.assign(new Error("Reference already exists"), { status: 422 }));
    await commit();
    expect(git.updateRef.mock.calls[0][0]).toMatchObject({ ref: "heads/iris-fix-1", sha: "new-commit", force: true });
  });

  it("does not hide other GitHub errors", async () => {
    git.createRef.mockRejectedValue(Object.assign(new Error("Forbidden"), { status: 403 }));
    await expect(commit()).rejects.toThrow("Forbidden");
  });
});

describe("openDraftPullRequest", () => {
  const open = () => service.openDraftPullRequest("1", "me", "app", { title: "t", body: "b", head: "iris-fix-1", base: "main" });

  it("opens a draft", async () => {
    pulls.list.mockResolvedValue({ data: [] });
    pulls.create.mockResolvedValue({ data: { html_url: "new" } });
    await expect(open()).resolves.toBe("new");
    expect(pulls.create.mock.calls[0][0].draft).toBe(true);
  });

  it("returns the PR that is already open instead of failing on a second try", async () => {
    pulls.list.mockResolvedValue({ data: [{ html_url: "existing" }] });
    await expect(open()).resolves.toBe("existing");
    expect(pulls.create).not.toHaveBeenCalled();
  });
});

describe("listRepositoriesFor", () => {
  it("only returns repos this person owns or can write to", async () => {
    const repo = (id: number, owner: number) => ({ id, name: `r${id}`, full_name: `o/r${id}`, owner: { id: owner, login: "o" } });
    paginate.mockResolvedValue([repo(1, 77), repo(2, 5), repo(3, 5), repo(4, 5)]);
    repos.getCollaboratorPermissionLevel.mockImplementation(async ({ repo: name }: any) => {
      if (name === "r4") throw Object.assign(new Error("Not Found"), { status: 404 });
      return { data: { permission: name === "r2" ? "write" : "read" } };
    });
    const list = await service.listRepositoriesFor("1", { githubId: "77", login: "me" });
    expect(list).toEqual([{ id: 1, full_name: "o/r1" }, { id: 2, full_name: "o/r2" }]);
  });
});
