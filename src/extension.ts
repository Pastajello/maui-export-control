import * as vscode from 'vscode';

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

                const document = await vscode.workspace.openTextDocument(uri);
                const editor = await vscode.window.showTextDocument(document);

                const startLine = editor.selection.active.line;

                const range = findControlRange(document, startLine, controlName);
                if (!range) {
                    vscode.window.showErrorMessage(
                        `Nie znaleziono końca kontrolki ${controlName}`
                    );
                    return;
                }

                const extractedXaml = document.getText(range);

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

                const className = target.fsPath
                    .split(/[\\/]/)
                    .pop()!
                    .replace('.xaml', '');

                /* === tworzenie nowych plików === */

                await vscode.workspace.fs.writeFile(
                    target,
                    Buffer.from(
                        generateContentViewXaml(className, extractedXaml),
                        'utf8'
                    )
                );

                await vscode.workspace.fs.writeFile(
                    vscode.Uri.file(target.fsPath + '.cs'),
                    Buffer.from(generateCodeBehind(className), 'utf8')
                );

                /* === podmiana w oryginalnym XAML === */

                const replacement = `<local:${className} />`;

                const edit = new vscode.WorkspaceEdit();
                edit.replace(uri, range, replacement);

                ensureLocalXmlns(document, edit);

                await vscode.workspace.applyEdit(edit);

                vscode.window.showInformationMessage(
                    `Wyodrębniono ${className}`
                );
            }
        )
    );
}

function findControlRange(
    document: vscode.TextDocument,
    startLine: number,
    controlName: string
): vscode.Range | null {

    const text = document.getText();

    const startOffset = document.offsetAt(
        new vscode.Position(startLine, 0)
    );

    let depth = 0;
    let started = false;

    let i = startOffset;

    while (i < text.length) {

        if (text[i] !== '<') {
            i++;
            continue;
        }

        if (text.startsWith(`</${controlName}`, i)) {
            const closeIndex = text.indexOf('>', i);
            if (closeIndex === -1) {
                return null;
            }

            depth--;

            if (started && depth === 0) {
                const endPos = document.positionAt(closeIndex + 1);
                return new vscode.Range(
                    document.positionAt(startOffset),
                    endPos
                );
            }

            i = closeIndex + 1;
            continue;
        }

        if (text.startsWith(`<${controlName}`, i)) {
            const endIndex = text.indexOf('>', i);
            if (endIndex === -1) {
                return null;
            }

            const tagContent = text.substring(i, endIndex + 1);

            const isSelfClosing = tagContent.endsWith('/>');

            if (!isSelfClosing) {
                depth++;
                started = true;
            }

            i = endIndex + 1;
            continue;
        }

        i++;
    }

    return null;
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

function generateContentViewXaml(
    className: string,
    content: string
): string {
    return `<?xml version="1.0" encoding="utf-8" ?>
<ContentView
    xmlns="http://schemas.microsoft.com/dotnet/2021/maui"
    xmlns:x="http://schemas.microsoft.com/winfx/2009/xaml"
    x:Class="${className}">
${content}
</ContentView>
`;
}

function generateCodeBehind(className: string): string {
    return `using Microsoft.Maui.Controls;

public partial class ${className} : ContentView
{
    public ${className}()
    {
        InitializeComponent();
    }
}
`;
}

export function deactivate() {}
