import * as vscode from 'vscode';
import { spawn } from 'child_process';
import * as path from 'path';

export function activate(context: vscode.ExtensionContext) {

	const provider: vscode.CodeActionProvider = {
		provideCodeActions(document, range) {

			const line = document.lineAt(range.start.line);
			const text = line.text;
			const cursorChar = range.start.character;

			const tagMatch = text.match(/^\s*<([A-Za-z0-9:.]+)/);
			if (!tagMatch) {
				return;
			}

			const tagStart = text.indexOf('<');
			const tagNameStart = tagStart + 1;
			const tagNameEnd = tagNameStart + tagMatch[1].length;

			if (cursorChar > tagNameEnd) {
				return;
			}

			const controlName = tagMatch[1];

			const action = new vscode.CodeAction(
				'Export to Control',
				vscode.CodeActionKind.RefactorExtract
			);

			action.command = {
				command: 'xaml-export-action',
				title: 'Export to Control',
				arguments: [document.uri, controlName]
			};

			return [action];
		}
	};

	context.subscriptions.push(
		vscode.languages.registerCodeActionsProvider('xaml', provider)
	);

	context.subscriptions.push(
		vscode.commands.registerCommand(
			'xaml-export-action',
			async (uri: vscode.Uri, controlName: string) => {

				const editor = vscode.window.activeTextEditor;
				if (!editor) {
					return;
				}

				const startLine = editor.selection.active.line;

				try {
					const result = await runDotnetExtractor(
						context,
						{
							filePath: uri.fsPath,
							startLine,
							controlName
						}
					);

					const document = await vscode.workspace.openTextDocument(uri);

					const startPos = document.positionAt(result.startOffset);
					const endPos = document.positionAt(result.endOffset);
					const range = new vscode.Range(startPos, endPos);

					const currentDir = vscode.Uri.joinPath(uri, '..');

					const target = await vscode.window.showSaveDialog({
						defaultUri: vscode.Uri.joinPath(
							currentDir,
							`${controlName}.xaml`
						),
						filters: { 'XAML': ['xaml'] }
					});

					if (!target) {
						return;
					}

					const className = path
						.basename(target.fsPath)
						.replace('.xaml', '');

					/* === zapis nowych plików === */

					await vscode.workspace.fs.writeFile(
						target,
						Buffer.from(
							result.generatedXaml,
							'utf8'
						)
					);

					await vscode.workspace.fs.writeFile(
						vscode.Uri.file(target.fsPath + '.cs'),
						Buffer.from(
							result.generatedCodeBehind,
							'utf8'
						)
					);

					/* === podmiana w oryginalnym pliku === */

					const edit = new vscode.WorkspaceEdit();
					edit.replace(uri, range, result.replacement);

					ensureLocalXmlns(document, edit);

					await vscode.workspace.applyEdit(edit);

					vscode.window.showInformationMessage(
						`Wyodrębniono ${className}`
					);

				} catch (err: any) {
					vscode.window.showErrorMessage(
						err?.message ?? 'Błąd uruchamiania ekstraktora'
					);
				}
			}
		)
	);
}

async function runDotnetExtractor(
	context: vscode.ExtensionContext,
	input: {
		filePath: string;
		startLine: number;
		controlName: string;
	}
): Promise<any> {

	const dllPath = path.join(
		context.extensionPath,
		'src',
		'dotnet',
		'dll',
		'XamlExtractor.dll'
	);

	return new Promise((resolve, reject) => {

		const proc = spawn(
			'dotnet',
			[dllPath],
			{ stdio: ['pipe', 'pipe', 'pipe'] }
		);

		let stdout = '';
		let stderr = '';

		proc.stdout.on('data', d => stdout += d.toString());
		proc.stderr.on('data', d => stderr += d.toString());

		proc.on('close', code => {
			if (code !== 0) {
				reject(new Error(stderr || 'Dotnet extractor failed'));
				return;
			}

			try {
				resolve(JSON.parse(stdout));
			} catch {
				reject(new Error('Niepoprawny JSON z C#'));
			}
		});
		var json = JSON.stringify(input);
		proc.stdin.write(json);
		proc.stdin.end();
	});
}

function ensureLocalXmlns(
	document: vscode.TextDocument,
	edit: vscode.WorkspaceEdit
) {
	const rootLine = document.lineAt(0);
	if (rootLine.text.includes('xmlns:local=')) {
		return;
	}

	const insertPos = new vscode.Position(
		0,
		rootLine.text.length
	);

	edit.insert(
		document.uri,
		insertPos,
		`\n    xmlns:local="clr-namespace:YourNamespace"`
	);
}

export function deactivate() { }
