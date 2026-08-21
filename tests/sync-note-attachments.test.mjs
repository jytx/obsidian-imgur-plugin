import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import esbuild from "esbuild";

const require = createRequire(import.meta.url);
const tmp = await mkdtemp(join(tmpdir(), "obsidian-imgur-plugin-test-"));

try {
	const bundlePath = join(tmp, "main.cjs");

	await esbuild.build({
		entryPoints: ["main.ts"],
		bundle: true,
		format: "cjs",
		platform: "node",
		outfile: bundlePath,
		logLevel: "silent",
		plugins: [
			{
				name: "obsidian-test-mock",
				setup(build) {
					build.onResolve({ filter: /^obsidian$/ }, () => ({
						path: "obsidian",
						namespace: "obsidian-test-mock",
					}));
					build.onLoad(
						{ filter: /^obsidian$/, namespace: "obsidian-test-mock" },
						() => ({
							loader: "js",
							contents: `
								class TAbstractFile {}
								class TFile extends TAbstractFile {}
								class TFolder extends TAbstractFile {}
								class Plugin {}
								class Modal {}
								class ButtonComponent {}
								class PluginSettingTab {}
								class Setting {}
								class Notice {
									constructor(message) {
										globalThis.__testNotices.push(message);
									}
								}
								function requestUrl(request) {
									return globalThis.__testRequestUrl(request);
								}
								globalThis.__ObsidianTestMock = { TFile };
								module.exports = {
									App: class {},
									ButtonComponent,
									Editor: class {},
									MarkdownView: class {},
									Menu: class {},
									Modal,
									Notice,
									Plugin,
									PluginSettingTab,
									requestUrl,
									Setting,
									TAbstractFile,
									TFile,
									TFolder,
								};
							`,
						}),
					);
				},
			},
			{
				name: "cos-test-mock",
				setup(build) {
					build.onResolve({ filter: /^cos-js-sdk-v5$/ }, () => ({
						path: "cos-js-sdk-v5",
						namespace: "cos-test-mock",
					}));
					build.onLoad(
						{ filter: /^cos-js-sdk-v5$/, namespace: "cos-test-mock" },
						() => ({
							loader: "js",
							contents: "module.exports = class COS {};",
						}),
					);
				},
			},
		],
	});

	const { default: ImgurPlugin } = require(bundlePath);
	const plugin = Object.create(ImgurPlugin.prototype);
	const note = { basename: "Mobile note", path: "Mobile note.md" };
	let uploadCount = 0;
	let requestCount = 0;
	let modifiedContent = null;

	globalThis.__testNotices = [];
	globalThis.__testRequestUrl = async () => {
		requestCount++;
		return {
			headers: { "content-type": "image/png" },
			arrayBuffer: new ArrayBuffer(1),
		};
	};

	plugin.settings = {
		bucket: "demo-123456",
		region: "ap-shanghai",
		customDomain: "",
		enableFileUpload: true,
		allowedFileExtensions: "pdf",
	};
	plugin.uploader = {
		uploadFile: async () => {
			uploadCount++;
			return {
				url: "https://demo-123456.cos.ap-shanghai.myqcloud.com/reuploaded.png",
				displayName: "reuploaded",
			};
		},
	};
	plugin.app = {
		vault: {
			read: async () =>
				"![already-synced](https://demo-123456.cos.ap-shanghai.myqcloud.com/images/already.png)",
			modify: async (_file, content) => {
				modifiedContent = content;
			},
		},
		metadataCache: {
			getFirstLinkpathDest: () => null,
		},
	};

	const result = await plugin.syncNoteAttachments(note, false);

	assert.equal(result.uploadedCount, 0);
	assert.equal(result.failedCount, 0);
	assert.equal(requestCount, 0);
	assert.equal(uploadCount, 0);
	assert.equal(modifiedContent, null);
} finally {
	await rm(tmp, { recursive: true, force: true });
}
