# DocuFind AI — Personal Document Search & Study Assistant

DocuFind AI is a browser-based document search and study assistant. It helps users build a personal document library, search document contents by keywords or meaning, extract text from supported files, and prepare study material from selected documents.

The project combines browser-based document processing with semantic search and study tools in one responsive interface.

## Project Team

- **Nipun Sharma** — 2025A6R027
- **Mayank Sharma** — 2025A6R008

**Institution:** MIET

## Key Features

### Document Library

- Select multiple files or choose a folder for indexing.
- Keep indexed documents in a browser-based library.
- Display document names, source paths, and matching text snippets.
- Detect duplicate files using file hashes.
- Clear the indexed library from the application.

### Document Search

- Search by document name or extracted content.
- Use approximate matching for less exact queries.
- Search document content using semantic embeddings.
- Rank semantic results by their similarity to the search query.
- Display search results with document details and matching information.

Semantic search uses the `Xenova/all-MiniLM-L6-v2` model through Transformers.js. The implementation splits document text into chunks, embeds the query and chunks, and compares their vectors. The displayed similarity score is a ranking signal—not a measure of answer correctness.

### Text Extraction and OCR

The application extracts text from supported document formats:

- PDF
- DOCX
- TXT
- Markdown
- CSV
- JSON
- HTML and HTM
- LOG
- JPG, JPEG, and PNG images

PDF.js is used for PDF text extraction, and Mammoth.js is used for DOCX text extraction. Tesseract.js provides OCR support for images and scanned PDF pages where text extraction is insufficient.

OCR results depend on scan quality, language support, and how clearly the text appears. Unclear handwriting or low-quality scans may produce incomplete or incorrect text.

### Study Assistant

The Study Assistant can use selected documents to support study activities, including:

- Generating summaries
- Identifying important topics
- Saving custom topics
- Creating practice tests
- Configuring test mode, difficulty, question count, and duration
- Reviewing test results

The generated study material depends on the text successfully extracted from the selected documents.

## Technology Stack

| Area | Technology |
|---|---|
| Frontend | HTML, CSS, JavaScript |
| Browser storage | IndexedDB |
| PDF text extraction | PDF.js |
| DOCX text extraction | Mammoth.js |
| OCR | Tesseract.js |
| Semantic embeddings | Transformers.js |
| Embedding model | `Xenova/all-MiniLM-L6-v2` |
| Semantic ranking | Vector similarity |
| Additional project components | Python backend and Streamlit-based semantic-search prototype |

## How It Works

1. The user selects files or a folder.
2. The application extracts text from supported files.
3. OCR is used when image-based content needs text recognition.
4. Extracted text and document metadata are saved in the browser’s IndexedDB library.
5. The user searches by filename, content, or semantic meaning.
6. Semantic search embeds the query and document text chunks, then ranks documents by similarity.
7. The user can select indexed documents in the Study Assistant to create study material and practice tests.

## Run the Frontend Locally

1. Download or clone the repository.
2. Open the project folder in Visual Studio Code.
3. Start a local web server from the project root. For example, with Python installed:

   ```bash
   python -m http.server 8000
   ```

4. Open `http://localhost:8000` in your browser.
5. Select files or a folder and test the indexing, search, and study features.

A local web server is recommended instead of opening `index.html` directly. The semantic model and external JavaScript libraries may need an internet connection on first use.

## Project Structure

The main browser application uses these files:

```text
MDC-PROJECT/
├── index.html       # Application layout and library references
├── style.css        # Responsive interface styling
├── app.js           # Document processing, storage, search, OCR, and study tools
├── semantic.js      # Browser-based semantic embedding and ranking
├── render.yaml      # Deployment configuration
├── README.md        # Project documentation
├── backend/         # Python backend components
├── frontend         # Additional project entry
└── project code     # Semantic-search prototype entry
```

This is a high-level overview of the repository entries visible in GitHub. Check the actual folder contents before relying on this tree as a complete inventory.

## Data Storage and Privacy

The browser application stores its indexed document library in IndexedDB, which is associated with the browser profile and website origin. The library is not automatically shared across devices or different browser profiles.

Document processing is designed to run in the browser. However, the application loads JavaScript libraries and the semantic model from external CDNs, so an internet connection may be required and those providers may receive requests for the resources. Review the deployment and network behavior before using confidential documents.

## Current Scope and Limitations

- Search quality depends on the text extracted from each document.
- OCR may be inaccurate for unclear scans or handwriting.
- Semantic search requires the embedding model to load successfully.
- Initial model loading can take time and requires network access to the configured model source.
- Browser storage is local to the browser profile and website origin; it is not a shared cloud library.
- Large files or large libraries may take longer to process and use more browser storage.
- Similarity scores help rank results and should not be interpreted as confidence scores.
- The Python backend and other repository entries should be reviewed separately to confirm their current integration and deployment behavior.

## Future Improvements

- Test and document the complete backend-to-frontend integration.
- Improve semantic indexing efficiency for large libraries.
- Add clearer OCR quality feedback and extraction error handling.
- Improve search evaluation using a representative set of queries and documents.
- Expand automated tests for file extraction, indexing, search, and study tools.
- Review deployment, data persistence, and privacy requirements before production use.

## Project Goal

DocuFind AI aims to make personal document collections easier to search, understand, and use for study by combining document indexing, semantic retrieval, OCR, and study-support features in a single browser-based application.
