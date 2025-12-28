using System;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Xml.Linq;

var input = JsonSerializer.Deserialize<Input>(
    Console.In.ReadToEnd(),
    new JsonSerializerOptions
    {
        PropertyNameCaseInsensitive = true
    }
);

if (input == null)
{
    Fail("Invalid input");
}

var text = File.ReadAllText(input.FilePath);

XDocument? doc = null;
try
{
    doc = XDocument.Parse(text, LoadOptions.PreserveWhitespace);
}
catch (Exception ex)
{
    Fail($"XAML parse error: {ex.Message}");
}

var target = FindElementAtLine(
    doc.Root!,
    input.ControlName,
    input.StartLine,
    text
);

if (target == null)
{
    Fail($"Element {input.ControlName} not found");
}

var extracted = target.ToString(SaveOptions.DisableFormatting);

/* offsets w oryginalnym pliku */
var startOffset = text.IndexOf(extracted, StringComparison.Ordinal);
if (startOffset < 0)
{
    Fail("Failed to locate extracted XAML in source");
}

var endOffset = startOffset + extracted.Length;

var output = new Output
{
    StartOffset = startOffset,
    EndOffset = endOffset,
    Replacement = $"<local:{input.ControlName} />",
    GeneratedXaml = GenerateContentViewXaml(
        input.ControlName,
        extracted
    ),
    GeneratedCodeBehind = GenerateCodeBehind(
        input.ControlName
    )
};

Console.Write(
    JsonSerializer.Serialize(output)
);

return;

/* ===================== helpers ===================== */

static XElement? FindElementAtLine(
    XElement root,
    string controlName,
    int startLine,
    string fullText
)
{
    var elements = root
        .DescendantsAndSelf()
        .Where(e => GetLocalName(e.Name) == controlName);

    foreach (var el in elements)
    {
        var raw = el.ToString(SaveOptions.DisableFormatting);
        var index = fullText.IndexOf(raw, StringComparison.Ordinal);
        if (index < 0)
        {
            continue;
        }

        var line = fullText
            .Substring(0, index)
            .Count(c => c == '\n');

        if (line == startLine)
        {
            return el;
        }
    }

    return null;
}

static string GetLocalName(XName name)
{
    var s = name.ToString();
    var idx = s.IndexOf(':');
    return idx >= 0 ? s[(idx + 1)..] : s;
}

static string GenerateContentViewXaml(
    string className,
    string content
)
{
    return
$@"<?xml version=""1.0"" encoding=""utf-8"" ?>
<ContentView
    xmlns=""http://schemas.microsoft.com/dotnet/2021/maui""
    xmlns:x=""http://schemas.microsoft.com/winfx/2009/xaml""
    x:Class=""{className}"">
{content}
</ContentView>
";
}

static string GenerateCodeBehind(string className)
{
    return
$@"using Microsoft.Maui.Controls;

public partial class {className} : ContentView
{{
    public {className}()
    {{
        InitializeComponent();
    }}
}}
";
}

static void Fail(string message)
{
    Console.Error.WriteLine(message);
    Environment.Exit(1);
}

/* ===================== models ===================== */

record Input(
    string FilePath,
    int StartLine,
    string ControlName
);

record Output
{
    public int StartOffset { get; init; }
    public int EndOffset { get; init; }
    public string Replacement { get; init; } = "";
    public string GeneratedXaml { get; init; } = "";
    public string GeneratedCodeBehind { get; init; } = "";
}
