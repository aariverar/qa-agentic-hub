from pathlib import Path


def convert_report_words_to_pdf(report_folder):
    word_folder = Path(report_folder) / "Evidencias_Word"
    pdf_folder = Path(report_folder) / "Evidencias_PDF"
    pdf_folder.mkdir(exist_ok=True)
    documents = sorted(path for path in word_folder.glob("*.docx") if not path.name.startswith("~$"))
    if not documents:
        return

    try:
        from win32com.client import DispatchEx
    except ImportError as exc:
        raise RuntimeError("Instala pywin32 para convertir evidencias a PDF.") from exc

    try:
        word = DispatchEx("Word.Application")
    except Exception as exc:
        raise RuntimeError("No se pudo iniciar Microsoft Word para generar los PDF.") from exc
    try:
        word.Visible = False
        word.DisplayAlerts = 0
        word.AutomationSecurity = 3
        for path in documents:
            output = pdf_folder / (path.stem + ".pdf")
            try:
                document = word.Documents.Open(
                    str(path.resolve()), ConfirmConversions=False,
                    ReadOnly=True, AddToRecentFiles=False,
                )
                try:
                    document.ExportAsFixedFormat(str(output.resolve()), 17)
                finally:
                    document.Close(False)
            except Exception as exc:
                raise RuntimeError(f"No se pudo convertir a PDF: {path}") from exc
            if not output.is_file() or output.stat().st_size == 0:
                raise RuntimeError(f"Word no genero el PDF esperado: {output}")
    finally:
        word.Quit()
