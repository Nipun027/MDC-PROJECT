/* =========================================================
   DOCUFIND AI — APP.JS
   Local Processing + OCR + Semantic Search
   ========================================================= */

(() => {
    "use strict";

    const $ = (id) => document.getElementById(id);

    const els = {
        searchForm: $("searchForm"),
        searchInput: $("searchInput"),
        contentSearch: $("contentSearch"),
        fuzzySearch: $("fuzzySearch"),
        fileInput: $("fileInput"),
        folderInput: $("folderInput"),
        uploadStatus: $("uploadStatus"),
        clearLibraryButton: $("clearLibraryButton"),
        documentCount: $("documentCount"),
        resultCount: $("resultCount"),
        libraryList: $("libraryList"),
        resultsList: $("resultsList"),
        searchMessage: $("searchMessage"),
        semanticStatus: $("semanticStatus"),
        semanticStatusText: $("semanticStatusText"),

        studySection: $("studySection"),
        studyDocument: $("studyDocument"),
        studyDetail: $("studyDetail"),
        summarizeButton: $("summarizeButton"),
        topicsButton: $("topicsButton"),
        testButton: $("testButton"),
        customTopic: $("customTopic"),
        saveTopicButton: $("saveTopicButton"),
        studyStatus: $("studyStatus"),
        studyOutput: $("studyOutput"),

        testConfiguration: $("testConfiguration"),
        testMode: $("testMode"),
        testDifficulty: $("testDifficulty"),
        questionCount: $("questionCount"),
        testDuration: $("testDuration"),
        beginTestButton: $("beginTestButton"),

        examArea: $("examArea"),
        examTimer: $("examTimer"),
        examProgress: $("examProgress"),
        examMarks: $("examMarks"),
        questionPalette: $("questionPalette"),
        questionContainer: $("questionContainer"),
        previousQuestionButton: $("previousQuestionButton"),
        nextQuestionButton: $("nextQuestionButton"),
        submitTestButton: $("submitTestButton"),

        testResults: $("testResults"),
        testResultContent: $("testResultContent"),
        reviewTestButton: $("reviewTestButton"),
        newTestButton: $("newTestButton")
    };

    const DB_NAME = "DocuFindAI_Database";
    const STORE_NAME = "documents";

    let db = null;
    let documents = [];

    let examQuestions = [];
    let currentQuestionIndex = 0;
    let examTimeRemaining = 0;
    let examTimerInterval = null;
    let examSubmitted = false;
    let examReviewMode = false;
    let lastExamResults = null;

    let selectedFilesPanel = null;

    // OCR worker reused for multiple images and PDF pages.
    let ocrWorker = null;
    let ocrWorkerPromise = null;

    /* =====================================================
       GENERAL HELPERS
       ===================================================== */

    function setStatus(element, message, isError = false) {
        if (!element) return;

        element.textContent = message;
        element.style.color = isError ? "#b91c1c" : "";
    }

    function setSemanticStatus(message, visible = true) {
        if (els.semanticStatusText) {
            els.semanticStatusText.textContent = message;
        }

        if (els.semanticStatus) {
            els.semanticStatus.hidden = !visible;
        }
    }

    function escapeHTML(value = "") {
        return String(value).replace(/[&<>"']/g, character => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        })[character]);
    }

    function makeId() {
        return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }

    function getExtension(name = "") {
        return name.split(".").pop().toLowerCase();
    }

    function normalizeText(text = "") {
        return String(text)
            .toLowerCase()
            .replace(/\s+/g, " ")
            .trim();
    }

    function getDocumentById(id) {
        return documents.find(
            doc => String(doc.id) === String(id)
        );
    }

    function getSelectedDocuments() {
        if (!els.studyDocument) return [];

        const selectedIds = Array.from(
            els.studyDocument.selectedOptions
        ).map(option => option.value);

        return selectedIds
            .map(id => getDocumentById(id))
            .filter(Boolean);
    }

    function shuffle(array) {
        const result = [...array];

        for (let i = result.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [result[i], result[j]] = [result[j], result[i]];
        }

        return result;
    }

    /* =====================================================
       INDEXED DB
       ===================================================== */

    function openDatabase() {
        return new Promise((resolve, reject) => {
            if (!window.indexedDB) {
                reject(
                    new Error("This browser does not support IndexedDB.")
                );
                return;
            }

            const request = indexedDB.open(DB_NAME, 1);

            request.onupgradeneeded = () => {
                const database = request.result;

                if (!database.objectStoreNames.contains(STORE_NAME)) {
                    database.createObjectStore(STORE_NAME, {
                        keyPath: "id"
                    });
                }
            };

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    function getAllDocuments() {
        return new Promise((resolve, reject) => {
            const transaction = db.transaction(
                STORE_NAME,
                "readonly"
            );

            const request = transaction
                .objectStore(STORE_NAME)
                .getAll();

            request.onsuccess = () => resolve(request.result || []);
            request.onerror = () => reject(request.error);
        });
    }

    function saveDocument(documentData) {
        return new Promise((resolve, reject) => {
            const transaction = db.transaction(
                STORE_NAME,
                "readwrite"
            );

            transaction
                .objectStore(STORE_NAME)
                .put(documentData);

            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
        });
    }

    function deleteAllDocuments() {
        return new Promise((resolve, reject) => {
            const transaction = db.transaction(
                STORE_NAME,
                "readwrite"
            );

            transaction
                .objectStore(STORE_NAME)
                .clear();

            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
        });
    }

    /* =====================================================
       OCR — TESSERACT.JS
       ===================================================== */

    async function getOCRWorker() {
        if (!window.Tesseract) {
            throw new Error(
                "Tesseract OCR did not load. Check your internet connection and refresh the page."
            );
        }

        if (ocrWorker) {
            return ocrWorker;
        }

        if (!ocrWorkerPromise) {
            ocrWorkerPromise = window.Tesseract
                .createWorker("eng")
                .then(worker => {
                    ocrWorker = worker;
                    return worker;
                })
                .catch(error => {
                    ocrWorkerPromise = null;
                    throw error;
                });
        }

        return ocrWorkerPromise;
    }

    async function recognizeImageText(imageSource) {
        const worker = await getOCRWorker();
        const result = await worker.recognize(imageSource);

        return result.data.text || "";
    }

    /* =====================================================
       IMAGE OCR — JPG, JPEG, PNG
       ===================================================== */

    async function extractImageOCR(file) {
        let canvas = null;
        let imageBitmap = null;
        let objectURL = null;

        try {
            canvas = document.createElement("canvas");

            if ("createImageBitmap" in window) {
                imageBitmap = await createImageBitmap(file);

                canvas.width = imageBitmap.width;
                canvas.height = imageBitmap.height;

                const context = canvas.getContext("2d");
                context.drawImage(imageBitmap, 0, 0);
            } else {
                objectURL = URL.createObjectURL(file);

                const image = new Image();

                await new Promise((resolve, reject) => {
                    image.onload = resolve;
                    image.onerror = reject;
                    image.src = objectURL;
                });

                canvas.width = image.naturalWidth;
                canvas.height = image.naturalHeight;

                const context = canvas.getContext("2d");
                context.drawImage(image, 0, 0);
            }

            return (await recognizeImageText(canvas)).trim();
        } finally {
            if (imageBitmap) {
                imageBitmap.close();
            }

            if (objectURL) {
                URL.revokeObjectURL(objectURL);
            }

            if (canvas) {
                canvas.width = 0;
                canvas.height = 0;
            }
        }
    }

    /* =====================================================
       PDF OCR — SCANNED PDF PAGES
       ===================================================== */

    async function extractPDFPageOCR(page) {
        const viewport = page.getViewport({
            scale: 1.6
        });

        const canvas = document.createElement("canvas");

        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);

        const context = canvas.getContext("2d");

        if (!context) {
            throw new Error(
                "Could not create a canvas for PDF OCR."
            );
        }

        try {
            await page.render({
                canvasContext: context,
                viewport
            }).promise;

            return await recognizeImageText(canvas);
        } finally {
            canvas.width = 0;
            canvas.height = 0;
        }
    }

    async function extractPDF(file) {
        if (!window.pdfjsLib) {
            throw new Error(
                "PDF support did not load. Refresh the page."
            );
        }

        const data = await file.arrayBuffer();

        const pdf = await pdfjsLib.getDocument({
            data
        }).promise;

        const pages = [];

        for (
            let pageNumber = 1;
            pageNumber <= pdf.numPages;
            pageNumber++
        ) {
            const page = await pdf.getPage(pageNumber);
            const content = await page.getTextContent();

            const nativeText = content.items
                .map(item => item.str || "")
                .join(" ")
                .trim();

            if (nativeText.length < 30) {
                setStatus(
                    els.uploadStatus,
                    `OCR reading scanned PDF page ${pageNumber} of ${pdf.numPages}...`
                );

                const ocrText = await extractPDFPageOCR(page);

                pages.push(
                    ocrText.trim() ||
                    `[No readable text found on PDF page ${pageNumber}]`
                );
            } else {
                pages.push(nativeText);
            }
        }

        return pages.join("\n\n");
    }

    /* =====================================================
       OTHER FILE EXTRACTION
       ===================================================== */

    async function extractDOCX(file) {
        if (!window.mammoth) {
            throw new Error(
                "DOCX support did not load. Refresh the page."
            );
        }

        const result = await mammoth.extractRawText({
            arrayBuffer: await file.arrayBuffer()
        });

        return result.value || "";
    }

    async function extractText(file) {
        const extension = getExtension(file.name);

        if (extension === "pdf") {
            return extractPDF(file);
        }

        if (extension === "docx") {
            return extractDOCX(file);
        }

        if (["jpg", "jpeg", "png"].includes(extension)) {
            setStatus(
                els.uploadStatus,
                `Reading image text using OCR: ${file.name}...`
            );

            return extractImageOCR(file);
        }

        return file.text();
    }

    /* =====================================================
       SELECTED DOCUMENTS DISPLAY
       ===================================================== */

    function createSelectedFilesPanel() {
        if (!els.studyDocument || selectedFilesPanel) return;

        selectedFilesPanel = $("selectedFilesInfo");

        if (!selectedFilesPanel) {
            selectedFilesPanel = document.createElement("div");
            selectedFilesPanel.id = "selectedFilesInfo";

            selectedFilesPanel.style.cssText = `
                margin-top: 12px;
                padding: 14px;
                background: #eef2ff;
                border: 1px solid #c7d2fe;
                border-radius: 10px;
                color: #3730a3;
                font-size: 14px;
            `;

            els.studyDocument.insertAdjacentElement(
                "afterend",
                selectedFilesPanel
            );
        }
    }

    function renderSelectedFiles() {
        if (!selectedFilesPanel) return;

        const selected = getSelectedDocuments();

        if (!selected.length) {
            selectedFilesPanel.innerHTML = `
                <strong>No documents selected</strong>
                <p style="margin:6px 0 0;">
                    Select one or more documents from the list above
                    or use the checkboxes in your Library.
                </p>
            `;
            return;
        }

        selectedFilesPanel.innerHTML = `
            <strong>
                ${selected.length} document(s) selected for studying
            </strong>

            <ul style="margin:10px 0 0;padding-left:22px;">
                ${selected.map(doc => `
                    <li style="margin-bottom:6px;">
                        <strong>${escapeHTML(doc.name)}</strong>
                        <br>
                        <small>${escapeHTML(doc.path || doc.name)}</small>
                    </li>
                `).join("")}
            </ul>
        `;
    }

    function syncLibraryCheckboxes() {
        if (!els.libraryList) return;

        const selectedIds = new Set(
            getSelectedDocuments().map(doc => String(doc.id))
        );

        els.libraryList
            .querySelectorAll("[data-select-library-doc]")
            .forEach(checkbox => {
                checkbox.checked = selectedIds.has(
                    String(checkbox.value)
                );
            });
    }

    function updateSelectedDocumentsDisplay() {
        renderSelectedFiles();
        syncLibraryCheckboxes();
    }

    /* =====================================================
       LIBRARY
       ===================================================== */

    function renderLibrary() {
        if (!els.libraryList) return;

        if (els.documentCount) {
            els.documentCount.textContent = String(documents.length);
        }

        if (!documents.length) {
            els.libraryList.innerHTML = `
                <div class="empty-state">
                    <h4>Your library is empty</h4>
                    <p>
                        Select documents above to start building
                        your library.
                    </p>
                </div>
            `;

            refreshStudyDocumentOptions();
            return;
        }

        els.libraryList.innerHTML = documents.map(doc => {
            const isPDF = getExtension(doc.name) === "pdf";

            const isImage = [
                "jpg", "jpeg", "png"
            ].includes(getExtension(doc.name));

            const selected = getSelectedDocuments().some(
                item => String(item.id) === String(doc.id)
            );

            const sizeKB = (
                Number(doc.size || 0) / 1024
            ).toFixed(1);

            return `
                <article class="library-item">

                    <div class="library-item-info">

                        <label style="
                            display:flex;
                            align-items:center;
                            gap:8px;
                            margin-bottom:10px;
                            cursor:pointer;
                        ">
                            <input
                                type="checkbox"
                                data-select-library-doc
                                value="${escapeHTML(doc.id)}"
                                ${selected ? "checked" : ""}
                            >

                            <strong>Select for studying</strong>
                        </label>

                        <h4>${escapeHTML(doc.name)}</h4>

                        <p>
                            <strong>Source:</strong>
                            ${escapeHTML(doc.path || doc.name)}
                        </p>

                        <p>
                            ${(doc.text || "").length.toLocaleString()}
                            characters indexed
                        </p>

                        ${isImage ? `
                            <p><strong>Image OCR processed</strong></p>
                        ` : ""}

                        <p>
                            File size: ${sizeKB} KB
                        </p>

                    </div>

                    <div class="library-item-actions">

                        ${(isPDF || isImage) && doc.file ? `
                            <button
                                type="button"
                                class="button button-secondary"
                                data-open-file="${escapeHTML(doc.id)}"
                            >
                                Open File
                            </button>
                        ` : ""}

                        <button
                            type="button"
                            class="button button-secondary"
                            data-study-doc="${escapeHTML(doc.id)}"
                        >
                            Study this
                        </button>

                    </div>

                </article>
            `;
        }).join("");

        refreshStudyDocumentOptions();
    }

    function refreshStudyDocumentOptions() {
        if (!els.studyDocument) return;

        const previousValues = Array.from(
            els.studyDocument.selectedOptions
        ).map(option => option.value);

        els.studyDocument.innerHTML = documents.map(doc => `
            <option value="${escapeHTML(doc.id)}">
                ${escapeHTML(doc.name)}
            </option>
        `).join("");

        Array.from(els.studyDocument.options).forEach(option => {
            option.selected = previousValues.includes(option.value);
        });

        updateSelectedDocumentsDisplay();
    }

    /* =====================================================
       UPLOAD
       ===================================================== */

    async function handleFiles(fileList) {
        const files = Array.from(fileList || []);

        if (!files.length) return;

        let added = 0;
        let skipped = 0;
        let failed = 0;

        setStatus(
            els.uploadStatus,
            `Processing ${files.length} file(s)...`
        );

        const supported = [
            "pdf", "docx", "txt", "md", "csv", "json",
            "html", "htm", "log", "jpg", "jpeg", "png"
        ];

        for (const file of files) {
            const extension = getExtension(file.name);

            if (!supported.includes(extension)) {
                skipped++;
                continue;
            }

            try {
                const path =
                    file.webkitRelativePath || file.name;

                const existing = documents.find(doc =>
                    doc.path === path &&
                    doc.name === file.name
                );

                if (existing) {
                    skipped++;
                    continue;
                }

                const text = await extractText(file);

                const documentData = {
                    id: makeId(),
                    name: file.name,
                    path,
                    type: file.type || extension,
                    size: file.size,
                    text: text || "",
                    file: [
                        "pdf", "jpg", "jpeg", "png"
                    ].includes(extension)
                        ? file
                        : null,
                    notes: "",
                    addedAt: new Date().toISOString()
                };

                await saveDocument(documentData);

                documents.push(documentData);
                added++;
            } catch (error) {
                console.error(
                    "File processing error:",
                    file.name,
                    error
                );

                failed++;
            }
        }

        renderLibrary();

        let message = `Finished. Added ${added} file(s).`;

        if (skipped) {
            message += ` Skipped ${skipped}.`;
        }

        if (failed) {
            message += ` Failed ${failed}. Check Console for details.`;
        }

        setStatus(els.uploadStatus, message, failed > 0);
    }

    /* =====================================================
       OPEN PDF / IMAGE
       ===================================================== */

    function openFile(documentId) {
        const doc = getDocumentById(documentId);

        if (!doc || !doc.file) {
            setStatus(
                els.uploadStatus,
                "The original file is unavailable. Upload it again to open it.",
                true
            );

            return;
        }

        const url = URL.createObjectURL(doc.file);
        const newWindow = window.open(url, "_blank");

        if (!newWindow) {
            const link = document.createElement("a");

            link.href = url;
            link.target = "_blank";
            link.rel = "noopener";
            link.click();
        }

        setTimeout(() => {
            URL.revokeObjectURL(url);
        }, 60000);
    }

    /* =====================================================
       KEYWORD SEARCH — FALLBACK
       ===================================================== */

    function scoreDocument(doc, query) {
        const normalizedQuery = normalizeText(query);

        if (!normalizedQuery) return 0;

        const title = normalizeText(doc.name);
        const content = normalizeText(doc.text);
        const words = normalizedQuery.split(" ").filter(Boolean);

        let score = 0;

        if (title.includes(normalizedQuery)) {
            score += 10;
        }

        if (
            els.contentSearch &&
            els.contentSearch.checked &&
            content.includes(normalizedQuery)
        ) {
            score += 6;
        }

        for (const word of words) {
            if (title.includes(word)) {
                score += 3;
            }

            if (
                els.contentSearch &&
                els.contentSearch.checked &&
                content.includes(word)
            ) {
                score += 1;
            }
        }

        if (
            els.fuzzySearch &&
            els.fuzzySearch.checked &&
            score === 0
        ) {
            const firstWord = words[0] || "";

            if (
                firstWord.length > 4 &&
                content.includes(firstWord.slice(0, -1))
            ) {
                score += 1;
            }
        }

        return score;
    }

    /* =====================================================
       SEARCH RESULTS DISPLAY
       ===================================================== */

    function renderSearchResults(results, query) {
        if (!els.resultsList) return;

        if (els.resultCount) {
            els.resultCount.textContent = String(results.length);
        }

        if (!results.length) {
            els.resultsList.innerHTML = `
                <div class="empty-state">
                    <p>
                        No matching documents found for
                        "${escapeHTML(query)}".
                    </p>
                </div>
            `;

            return;
        }

        els.resultsList.innerHTML = results.map(({ doc, score }) => {
            const text = doc.text || "";

            const index = normalizeText(text).indexOf(
                normalizeText(query)
            );

            const snippet = index >= 0
                ? text.slice(
                    Math.max(0, index - 120),
                    index + 260
                )
                : text.slice(0, 300);

            return `
                <article class="result-card">

                    <h4>${escapeHTML(doc.name)}</h4>

                    <p>
                        <strong>Source:</strong>
                        ${escapeHTML(doc.path || doc.name)}
                    </p>

                    <p>
                        <strong>Relevance score:</strong>
                        ${score}${typeof score === "number" && score <= 100 ? "%" : ""}
                    </p>

                    <p>
                        ${escapeHTML(
                            snippet || "No readable text was extracted."
                        )}
                    </p>

                    <button
                        type="button"
                        class="button button-secondary"
                        data-study-doc="${escapeHTML(doc.id)}"
                    >
                        Study this document
                    </button>

                </article>
            `;
        }).join("");
    }

    /* =====================================================
       SEARCH — SEMANTIC + KEYWORD FALLBACK
       ===================================================== */

    async function performSearch(event) {
        if (event) event.preventDefault();

        const query = els.searchInput
            ? els.searchInput.value.trim()
            : "";

        if (!query) {
            setStatus(
                els.searchMessage,
                "Enter a search term to get started."
            );

            setSemanticStatus("", false);

            if (els.resultsList) {
                els.resultsList.innerHTML = `
                    <div class="empty-state">
                        <p>Your search results will appear here.</p>
                    </div>
                `;
            }

            if (els.resultCount) {
                els.resultCount.textContent = "0";
            }

            return;
        }

        if (!documents.length) {
            setStatus(
                els.searchMessage,
                "Your library is empty. Upload documents before searching."
            );

            setSemanticStatus("", false);

            if (els.resultsList) {
                els.resultsList.innerHTML = `
                    <div class="empty-state">
                        <p>Upload documents to search your library.</p>
                    </div>
                `;
            }

            if (els.resultCount) {
                els.resultCount.textContent = "0";
            }

            return;
        }

        setStatus(els.searchMessage, "Searching your library...");
        setSemanticStatus("Loading semantic search model…");

        try {
            if (typeof window.semanticSearchDocuments !== "function") {
                throw new Error("Semantic search module is not available.");
            }

            const semanticResults = await window.semanticSearchDocuments(
                query,
                documents
            );

            const results = semanticResults.map(item => ({
                doc: item.document,
                score: item.score
            }));

            setStatus(
                els.searchMessage,
                `Semantic search completed. Showing ${results.length} matching document(s).`
            );

            setSemanticStatus(
                "Semantic search is active. Results are ranked by meaning similarity."
            );

            renderSearchResults(results, query);
        } catch (error) {
            console.error("Semantic search error:", error);

            const results = documents
                .map(doc => ({
                    doc,
                    score: scoreDocument(doc, query)
                }))
                .filter(item => item.score > 0)
                .sort((a, b) => b.score - a.score);

            setStatus(
                els.searchMessage,
                `Semantic search could not run. Showing ${results.length} keyword match(es) instead.`
            );

            setSemanticStatus(
                "Semantic search unavailable. Keyword search fallback is active."
            );

            renderSearchResults(results, query);
        }
    }

    /* =====================================================
       STUDY ASSISTANT
       ===================================================== */

    function getStudyText(documentsToStudy) {
        return documentsToStudy.map(doc => {
            const notes = doc.notes
                ? `\nAdditional notes:\n${doc.notes}`
                : "";

            return `
SOURCE DOCUMENT: ${doc.name}
SOURCE PATH: ${doc.path || doc.name}

${doc.text || ""}${notes}
`;
        }).join("\n\n--------------------------------\n\n");
    }

    function getSentences(text) {
        return String(text)
            .replace(/\s+/g, " ")
            .split(/(?<=[.!?])\s+/)
            .map(sentence => sentence.trim())
            .filter(sentence =>
                sentence.length > 35 &&
                sentence.length < 700
            );
    }

    function summarizeText(text, detail) {
        const sentences = getSentences(text);

        if (!sentences.length) {
            return text.slice(0, 1500) ||
                "No readable text is available in the selected documents.";
        }

        const amount = {
            short: 5,
            medium: 12,
            long: 22
        }[detail] || 12;

        return sentences
            .slice(0, amount)
            .map((sentence, index) =>
                `${index + 1}. ${sentence}`
            )
            .join("\n\n");
    }

    /* =====================================================
       IMPORTANT TOPICS
       ===================================================== */

    const TOPIC_STOP_WORDS = new Set([
        "this", "that", "with", "from", "have", "were",
        "been", "their", "there", "which", "when", "what",
        "where", "will", "would", "could", "should", "about",
        "into", "also", "than", "then", "these", "those",
        "such", "your", "they", "them", "each", "only",
        "more", "some", "very", "because", "while", "using",
        "used", "under", "over", "after", "before", "between",
        "through", "being", "does", "doing", "both", "other",
        "most", "many", "much", "make", "made", "same",
        "every", "must", "shall", "can", "the", "and",
        "for", "are", "was", "but", "not", "you", "our",
        "out", "all", "any", "its", "his", "her", "she",
        "him", "has", "had", "how", "why", "who", "may",
        "might", "one", "two", "three", "first", "second",
        "now", "here", "thus", "therefore", "example",
        "figure", "table", "page", "chapter", "section",
        "following", "given", "known", "according", "within",
        "without", "per", "etc"
    ]);

    function cleanTopicWord(word) {
        return String(word || "")
            .toLowerCase()
            .replace(/[^a-z-]/g, "")
            .trim();
    }

    function getTopicWords(text) {
        const words = normalizeText(text)
            .match(/[a-z][a-z-]{3,}/g) || [];

        return words
            .map(cleanTopicWord)
            .filter(word =>
                word.length >= 4 &&
                !TOPIC_STOP_WORDS.has(word)
            );
    }

    function extractPossibleHeadings(text) {
        const lines = String(text || "")
            .split(/\n+/)
            .map(line => line.trim())
            .filter(Boolean);

        const headings = [];

        for (const line of lines) {
            const clean = line
                .replace(/^[\d.\s-]+/, "")
                .replace(/[:\s]+$/, "")
                .trim();

            if (
                clean.length >= 4 &&
                clean.length <= 90 &&
                !/[.!?]$/.test(clean) &&
                (
                    /^[A-Z0-9\s:&()/-]+$/.test(clean) ||
                    /^(chapter|unit|module|topic|definition|introduction|conclusion|advantages|disadvantages|types|applications|characteristics|working|architecture|algorithm|features)\b/i.test(clean)
                )
            ) {
                if (/[a-zA-Z]/.test(clean)) {
                    headings.push(clean);
                }
            }
        }

        return [...new Set(headings)].slice(0, 20);
    }

    function findExamTopics(text) {
        const cleanText = String(text || "");

        if (!cleanText.trim()) {
            return "No readable text is available.";
        }

        const words = getTopicWords(cleanText);
        const wordFrequency = new Map();

        for (const word of words) {
            wordFrequency.set(
                word,
                (wordFrequency.get(word) || 0) + 1
            );
        }

        const phraseFrequency = new Map();

        for (let i = 0; i < words.length - 1; i++) {
            const phrase = `${words[i]} ${words[i + 1]}`;

            if (words[i] === words[i + 1]) continue;

            phraseFrequency.set(
                phrase,
                (phraseFrequency.get(phrase) || 0) + 1
            );
        }

        const recurringWords = [...wordFrequency.entries()]
            .filter(([, count]) => count >= 2)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 12);

        const recurringPhrases = [...phraseFrequency.entries()]
            .filter(([, count]) => count >= 2)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 10);

        const headings = extractPossibleHeadings(cleanText);
        const output = [];

        if (headings.length) {
            output.push("POSSIBLE DOCUMENT HEADINGS");
            output.push("--------------------------");

            headings.forEach((heading, index) => {
                output.push(`${index + 1}. ${heading}`);
            });

            output.push("");
        }

        if (recurringPhrases.length) {
            output.push("RECURRING TWO-WORD CONCEPTS");
            output.push("---------------------------");

            recurringPhrases.forEach(([phrase, count], index) => {
                output.push(
                    `${index + 1}. ${phrase} — found ${count} times`
                );
            });

            output.push("");
        }

        if (recurringWords.length) {
            output.push("IMPORTANT RECURRING TERMS");
            output.push("-------------------------");

            recurringWords.forEach(([word, count], index) => {
                output.push(
                    `${index + 1}. ${word} — found ${count} times`
                );
            });
        }

        if (!output.length) {
            const commonWords = [...wordFrequency.entries()]
                .sort((a, b) => b[1] - a[1])
                .slice(0, 10);

            if (!commonWords.length) {
                return "No clear topics could be extracted. Check whether the selected documents contain readable text.";
            }

            output.push(
                "POSSIBLE IMPORTANT TERMS (NOT REPEATED)"
            );
            output.push("--------------------------------------");

            commonWords.forEach(([word, count], index) => {
                output.push(
                    `${index + 1}. ${word} — found ${count} time(s)`
                );
            });
        }

        output.push("");
        output.push("HOW TO USE THESE TOPICS");
        output.push("----------------------");
        output.push(
            "These are revision clues based on text frequency and formatting, not an understanding of the subject. Check the original documents."
        );

        return output.join("\n");
    }

    /* =====================================================
       STUDY OUTPUT
       ===================================================== */

    function showStudyOutput(title, content, selectedDocuments) {
        if (!els.studyOutput) return;

        const sources = selectedDocuments.map(doc => `
            <li>
                <strong>${escapeHTML(doc.name)}</strong>
                <br>
                <small>${escapeHTML(doc.path || doc.name)}</small>
            </li>
        `).join("");

        els.studyOutput.innerHTML = `
            <h4>${escapeHTML(title)}</h4>

            <p><strong>Selected source documents:</strong></p>

            <ul>${sources}</ul>

            <pre>${escapeHTML(content)}</pre>

            <p class="field-help">
                Generated using local text processing.
                This is an extractive result, not an AI-generated explanation.
                Verify important exam facts against the original document.
            </p>
        `;
    }

    function runStudyAction(action) {
        const selectedDocuments = getSelectedDocuments();

        if (!selectedDocuments.length) {
            setStatus(
                els.studyStatus,
                "Select at least one document from the study list.",
                true
            );

            return;
        }

        const text = getStudyText(selectedDocuments);

        if (!text.trim()) {
            setStatus(
                els.studyStatus,
                "The selected documents contain no readable text.",
                true
            );

            return;
        }

        if (action === "summary") {
            const detail = els.studyDetail
                ? els.studyDetail.value
                : "medium";

            showStudyOutput(
                "Document Summary",
                summarizeText(text, detail),
                selectedDocuments
            );
        } else if (action === "topics") {
            showStudyOutput(
                "Important / Recurring Exam Topics",
                findExamTopics(text),
                selectedDocuments
            );
        }

        setStatus(
            els.studyStatus,
            `Study material created from ${selectedDocuments.length} document(s).`
        );
    }

    /* =====================================================
       SAVE ADDITIONAL NOTES
       ===================================================== */

    async function saveAdditionalInformation() {
        const selectedDocuments = getSelectedDocuments();

        if (!selectedDocuments.length) {
            setStatus(
                els.studyStatus,
                "Select a document before saving notes.",
                true
            );

            return;
        }

        const notes = els.customTopic
            ? els.customTopic.value.trim()
            : "";

        try {
            for (const doc of selectedDocuments) {
                doc.notes = notes;
                await saveDocument(doc);
            }

            setStatus(
                els.studyStatus,
                `Notes saved for ${selectedDocuments.length} document(s).`
            );
        } catch (error) {
            console.error(error);

            setStatus(
                els.studyStatus,
                "Could not save the additional information.",
                true
            );
        }
    }

    function selectDocumentForStudy(documentId) {
        const doc = getDocumentById(documentId);

        if (!doc || !els.studyDocument) return;

        Array.from(els.studyDocument.options).forEach(option => {
            option.selected =
                option.value === String(doc.id);
        });

        if (els.customTopic) {
            els.customTopic.value = doc.notes || "";
        }

        if (els.studyOutput) {
            els.studyOutput.innerHTML = "";
        }

        updateSelectedDocumentsDisplay();

        setStatus(
            els.studyStatus,
            `Selected ${doc.name}.`
        );

        if (els.studySection) {
            els.studySection.scrollIntoView({
                behavior: "smooth",
                block: "center"
            });
        }
    }

    /* =====================================================
       LOCAL QUESTION GENERATION
       ===================================================== */

    function extractKeywords(sentence) {
        const words = sentence.match(
            /[A-Za-z][A-Za-z-]{3,}/g
        ) || [];

        return [...new Set(words.filter(word =>
            !TOPIC_STOP_WORDS.has(word.toLowerCase())
        ))];
    }

    function createMCQ(sentence, allSentences, difficulty) {
        const keywords = extractKeywords(sentence);

        if (!keywords.length) return null;

        const answer = [...keywords].sort(
            (a, b) => b.length - a.length
        )[0];

        const escapedAnswer = answer.replace(
            /[.*+?^${}()|[\]\\]/g,
            "\\$&"
        );

        const blankedSentence = sentence.replace(
            new RegExp(`\\b${escapedAnswer}\\b`, "i"),
            "________"
        );

        const distractors = [];

        for (const otherSentence of allSentences) {
            if (otherSentence === sentence) continue;

            const otherKeywords = extractKeywords(otherSentence);

            for (const word of otherKeywords) {
                if (
                    word.toLowerCase() !== answer.toLowerCase() &&
                    !distractors.some(item =>
                        item.toLowerCase() === word.toLowerCase()
                    )
                ) {
                    distractors.push(word);
                }
            }
        }

        if (distractors.length < 3) return null;

        const options = shuffle([
            answer,
            ...shuffle(distractors).slice(0, 3)
        ]);

        return {
            type: "mcq",
            label: "Multiple Choice Question",
            question:
                `Complete the statement based on the document:\n${blankedSentence}`,
            options,
            answer: options.indexOf(answer),
            marks: difficulty === "hard" ? 2 : 1,
            sourceSentence: sentence
        };
    }

    function createStatementQuestion(sentence, allSentences) {
        const otherSentences = allSentences.filter(
            item => item !== sentence
        );

        if (!otherSentences.length) return null;

        const options = shuffle([
            sentence,
            ...shuffle(otherSentences).slice(0, 3)
        ]);

        if (options.length < 2) return null;

        return {
            type: "statement",
            label: "Statement-Based Question",
            question:
                "Select the statement you would use as direct evidence from the source document:",
            options,
            answer: null,
            correctStatement: sentence,
            marks: 2
        };
    }

    function createTrueFalseQuestion(sentence) {
        return {
            type: "truefalse",
            label: "Statement Evaluation",
            question:
                `Is the following statement supported by the selected document?\n\n"${sentence}"`,
            options: ["True", "False"],
            answer: 0,
            marks: 1,
            sourceSentence: sentence
        };
    }

    function createShortQuestion(sentence) {
        return {
            type: "short",
            label: "Short Answer Question",
            question:
                `Explain the main idea of the following passage in your own words:\n\n"${sentence}"`,
            answer: null,
            marks: 3,
            sourceSentence: sentence
        };
    }

    function createLongQuestion(sentence) {
        return {
            type: "long",
            label: "Long Answer Question",
            question:
                `Write a detailed explanation of the concept presented below. Include its meaning, important points and an example where appropriate:\n\n"${sentence}"`,
            answer: null,
            marks: 5,
            sourceSentence: sentence
        };
    }

    function generateQuestions(
        text,
        mode,
        difficulty,
        requestedCount
    ) {
        const sentences = getSentences(text);

        if (sentences.length < 3) {
            return [];
        }

        const shuffledSentences = shuffle(sentences);
        const questions = [];

        const addQuestion = question => {
            if (question) questions.push(question);
        };

        if (mode === "mcq") {
            for (const sentence of shuffledSentences) {
                addQuestion(
                    createMCQ(sentence, sentences, difficulty)
                );

                if (questions.length >= requestedCount) break;
            }
        } else if (mode === "statement") {
            for (
                let i = 0;
                i < shuffledSentences.length;
                i++
            ) {
                if (i % 2 === 0) {
                    addQuestion(
                        createStatementQuestion(
                            shuffledSentences[i],
                            sentences
                        )
                    );
                } else {
                    addQuestion(
                        createTrueFalseQuestion(
                            shuffledSentences[i]
                        )
                    );
                }

                if (questions.length >= requestedCount) break;
            }
        } else {
            const types = [
                "mcq",
                "statement",
                "short",
                "long"
            ];

            let index = 0;

            while (
                questions.length < requestedCount &&
                index < shuffledSentences.length
            ) {
                const sentence = shuffledSentences[index];
                const type =
                    types[questions.length % types.length];

                if (type === "mcq") {
                    addQuestion(
                        createMCQ(sentence, sentences, difficulty)
                    );
                } else if (type === "statement") {
                    addQuestion(
                        createStatementQuestion(
                            sentence,
                            sentences
                        )
                    );
                } else if (type === "short") {
                    addQuestion(createShortQuestion(sentence));
                } else {
                    addQuestion(createLongQuestion(sentence));
                }

                index++;
            }
        }

        return shuffle(questions).slice(0, requestedCount);
    }

    /* =====================================================
       TEST SETUP
       ===================================================== */

    function showTestConfiguration() {
        const selectedDocuments = getSelectedDocuments();

        if (!selectedDocuments.length) {
            setStatus(
                els.studyStatus,
                "Select at least one document before starting a test.",
                true
            );

            return;
        }

        const text = getStudyText(selectedDocuments);

        if (getSentences(text).length < 3) {
            setStatus(
                els.studyStatus,
                "There is not enough readable text to create a test. Select documents with more text.",
                true
            );

            return;
        }

        els.testConfiguration.hidden = false;
        els.examArea.hidden = true;
        els.testResults.hidden = true;

        els.testConfiguration.scrollIntoView({
            behavior: "smooth",
            block: "center"
        });

        setStatus(
            els.studyStatus,
            "Choose your examination settings and begin."
        );
    }

    function beginTest() {
        const selectedDocuments = getSelectedDocuments();

        if (!selectedDocuments.length) {
            setStatus(
                els.studyStatus,
                "Select documents first.",
                true
            );

            return;
        }

        const text = getStudyText(selectedDocuments);

        const mode = els.testMode.value;
        const difficulty = els.testDifficulty.value;
        const count = Number(els.questionCount.value);

        examQuestions = generateQuestions(
            text,
            mode,
            difficulty,
            count
        );

        if (!examQuestions.length) {
            setStatus(
                els.studyStatus,
                "Could not generate enough questions. Try another document.",
                true
            );

            return;
        }

        currentQuestionIndex = 0;
        examSubmitted = false;
        examReviewMode = false;
        lastExamResults = null;

        examQuestions.forEach(question => {
            question.userAnswer = null;
        });

        examTimeRemaining =
            Number(els.testDuration.value) * 60;

        els.testConfiguration.hidden = true;
        els.testResults.hidden = true;
        els.examArea.hidden = false;

        renderExam();
        startExamTimer();

        els.examArea.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });
    }

    /* =====================================================
       EXAM TIMER
       ===================================================== */

    function formatTime(seconds) {
        const minutes = Math.floor(seconds / 60);
        const remainingSeconds = seconds % 60;

        return (
            `${String(minutes).padStart(2, "0")}:` +
            `${String(remainingSeconds).padStart(2, "0")}`
        );
    }

    function updateTimerDisplay() {
        if (els.examTimer) {
            els.examTimer.textContent =
                formatTime(examTimeRemaining);
        }
    }

    function startExamTimer() {
        stopExamTimer();
        updateTimerDisplay();

        examTimerInterval = setInterval(() => {
            if (examSubmitted) {
                stopExamTimer();
                return;
            }

            examTimeRemaining--;
            updateTimerDisplay();

            if (examTimeRemaining <= 0) {
                stopExamTimer();
                submitExam(true);
            }
        }, 1000);
    }

    function stopExamTimer() {
        if (examTimerInterval !== null) {
            clearInterval(examTimerInterval);
            examTimerInterval = null;
        }
    }

    /* =====================================================
       EXAM ANSWER HANDLING
       ===================================================== */

    function saveCurrentAnswer() {
        if (examSubmitted || examReviewMode) return;

        const question =
            examQuestions[currentQuestionIndex];

        if (!question) return;

        if (
            question.type === "mcq" ||
            question.type === "statement" ||
            question.type === "truefalse"
        ) {
            const selected =
                els.questionContainer.querySelector(
                    'input[name="examAnswer"]:checked'
                );

            question.userAnswer = selected
                ? Number(selected.value)
                : null;
        } else {
            const textarea = $("descriptiveAnswer");

            question.userAnswer = textarea
                ? textarea.value
                : "";
        }
    }

    function isQuestionAnswered(question) {
        if (
            question.type === "mcq" ||
            question.type === "statement" ||
            question.type === "truefalse"
        ) {
            return (
                question.userAnswer !== null &&
                question.userAnswer !== undefined
            );
        }

        return Boolean(
            String(question.userAnswer || "").trim()
        );
    }

    function renderQuestionPalette() {
        els.questionPalette.innerHTML =
            examQuestions.map((question, index) => {
                const classes = [
                    index === currentQuestionIndex
                        ? "current"
                        : "",
                    isQuestionAnswered(question)
                        ? "answered"
                        : ""
                ].filter(Boolean).join(" ");

                return `
                    <button
                        type="button"
                        class="${classes}"
                        data-question-index="${index}"
                        aria-label="Go to question ${index + 1}"
                    >
                        ${index + 1}
                    </button>
                `;
            }).join("");
    }

    function renderQuestion() {
        const question =
            examQuestions[currentQuestionIndex];

        if (!question) return;

        const answerDisabled =
            examSubmitted || examReviewMode;

        let answerHTML = "";

        if (
            question.type === "mcq" ||
            question.type === "statement" ||
            question.type === "truefalse"
        ) {
            answerHTML = question.options.map(
                (option, index) => `
                    <label class="question-option">

                        <input
                            type="radio"
                            name="examAnswer"
                            value="${index}"
                            ${question.userAnswer === index
                                ? "checked"
                                : ""}
                            ${answerDisabled ? "disabled" : ""}
                        >

                        <span>${escapeHTML(option)}</span>

                    </label>
                `
            ).join("");
        } else {
            answerHTML = `
                <textarea
                    id="descriptiveAnswer"
                    class="question-answer-input"
                    placeholder="Write your answer here..."
                    ${answerDisabled ? "disabled" : ""}
                >${escapeHTML(question.userAnswer || "")}</textarea>

                <p class="field-help">
                    This descriptive answer is saved for your review.
                    Local mode does not automatically grade written answers.
                </p>
            `;
        }

        let reviewHTML = "";

        if (examReviewMode) {
            if (question.type === "statement") {
                reviewHTML = `
                    <p>
                        <strong>Document-supported statement:</strong>
                        ${escapeHTML(question.correctStatement)}
                    </p>
                `;
            } else if (
                question.type === "short" ||
                question.type === "long"
            ) {
                reviewHTML = `
                    <p>
                        <strong>Reference from source:</strong>
                        ${escapeHTML(question.sourceSentence)}
                    </p>
                `;
            } else {
                reviewHTML = `
                    <p>
                        <strong>Correct answer:</strong>
                        ${escapeHTML(
                            question.options[question.answer]
                        )}
                    </p>
                `;
            }
        }

        els.questionContainer.innerHTML = `
            <span class="question-type">
                ${escapeHTML(question.label)}
            </span>

            <h4>
                Question ${currentQuestionIndex + 1}.
                ${escapeHTML(question.question)}
            </h4>

            <p class="field-help">
                ${question.marks} mark(s)
            </p>

            <div class="question-answers">
                ${answerHTML}
            </div>

            ${reviewHTML}
        `;

        if (examReviewMode) {
            const result = question.result;

            if (result === true) {
                els.questionContainer.insertAdjacentHTML(
                    "beforeend",
                    `<p class="review-correct">Correct answer</p>`
                );
            } else if (result === false) {
                els.questionContainer.insertAdjacentHTML(
                    "beforeend",
                    `<p class="review-incorrect">Incorrect answer</p>`
                );
            } else {
                els.questionContainer.insertAdjacentHTML(
                    "beforeend",
                    `<p class="field-help">Requires manual evaluation.</p>`
                );
            }
        }

        els.examProgress.textContent =
            `Question ${currentQuestionIndex + 1} of ${examQuestions.length}`;

        const totalMarks = examQuestions.reduce(
            (total, item) => total + item.marks,
            0
        );

        els.examMarks.textContent =
            `${totalMarks} Total Marks`;

        els.previousQuestionButton.disabled =
            currentQuestionIndex === 0;

        els.nextQuestionButton.disabled =
            currentQuestionIndex === examQuestions.length - 1;

        els.previousQuestionButton.hidden =
            examReviewMode;

        els.nextQuestionButton.hidden =
            examReviewMode;

        els.submitTestButton.hidden =
            examSubmitted || examReviewMode;
    }

    function renderExam() {
        renderQuestionPalette();
        renderQuestion();
    }

    function goToQuestion(index) {
        if (
            index < 0 ||
            index >= examQuestions.length
        ) {
            return;
        }

        if (!examSubmitted && !examReviewMode) {
            saveCurrentAnswer();
        }

        currentQuestionIndex = index;
        renderExam();
    }

    /* =====================================================
       EXAM MARKING
       ===================================================== */

    function evaluateExam() {
        let obtainedMarks = 0;
        let objectiveMaximum = 0;
        let objectiveObtained = 0;
        let descriptiveCount = 0;

        let correctCount = 0;
        let incorrectCount = 0;
        let unansweredCount = 0;

        for (const question of examQuestions) {
            if (
                question.type === "mcq" ||
                question.type === "truefalse"
            ) {
                objectiveMaximum += question.marks;

                if (question.userAnswer === null) {
                    question.result = false;
                    unansweredCount++;
                } else if (
                    question.userAnswer === question.answer
                ) {
                    question.result = true;
                    obtainedMarks += question.marks;
                    objectiveObtained += question.marks;
                    correctCount++;
                } else {
                    question.result = false;
                    incorrectCount++;
                }
            } else if (question.type === "statement") {
                descriptiveCount++;

                const selectedOption =
                    question.userAnswer === null
                        ? null
                        : question.options[question.userAnswer];

                question.result = null;

                if (!selectedOption) {
                    unansweredCount++;
                }
            } else {
                descriptiveCount++;
                question.result = null;

                if (!String(question.userAnswer || "").trim()) {
                    unansweredCount++;
                }
            }
        }

        const totalMarks = examQuestions.reduce(
            (total, question) => total + question.marks,
            0
        );

        const percentage = objectiveMaximum > 0
            ? (objectiveObtained / objectiveMaximum) * 100
            : 0;

        return {
            obtainedMarks,
            objectiveMaximum,
            totalMarks,
            percentage,
            correctCount,
            incorrectCount,
            unansweredCount,
            descriptiveCount
        };
    }

    function submitExam(isAutomatic = false) {
        if (examSubmitted) return;

        if (!isAutomatic) {
            const confirmed = window.confirm(
                "Are you sure you want to submit your examination?"
            );

            if (!confirmed) return;
        }

        saveCurrentAnswer();

        examSubmitted = true;
        stopExamTimer();
        lastExamResults = evaluateExam();

        els.examArea.hidden = true;
        els.testResults.hidden = false;

        const result = lastExamResults;

        els.testResultContent.innerHTML = `
            <div class="result-stat">
                <span>Objective marks obtained</span>
                <strong>
                    ${result.obtainedMarks} /
                    ${result.objectiveMaximum}
                </strong>
            </div>

            <div class="result-stat">
                <span>Objective score percentage</span>
                <strong>
                    ${result.percentage.toFixed(1)}%
                </strong>
            </div>

            <div class="result-stat">
                <span>Correct objective answers</span>
                <strong>${result.correctCount}</strong>
            </div>

            <div class="result-stat">
                <span>Incorrect objective answers</span>
                <strong>${result.incorrectCount}</strong>
            </div>

            <div class="result-stat">
                <span>Unanswered questions</span>
                <strong>${result.unansweredCount}</strong>
            </div>

            <div class="result-stat">
                <span>
                    Descriptive / statement questions requiring review
                </span>
                <strong>${result.descriptiveCount}</strong>
            </div>

            <p class="field-help">
                ${isAutomatic
                    ? "Your test was automatically submitted because the timer ended."
                    : "Your test was submitted successfully."}
            </p>

            <p class="field-help">
                The objective score is not your final overall percentage.
                Statement selection and descriptive questions require
                manual checking in this local version.
            </p>
        `;

        els.testResults.scrollIntoView({
            behavior: "smooth",
            block: "center"
        });
    }

    function reviewExam() {
        if (!examSubmitted) return;

        examReviewMode = true;
        currentQuestionIndex = 0;

        els.testResults.hidden = true;
        els.examArea.hidden = false;

        els.examTimer.textContent = "Submitted";
        els.examProgress.textContent = "Answer Review";

        renderExam();

        els.examArea.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });
    }

    function startNewTest() {
        stopExamTimer();

        examQuestions = [];
        currentQuestionIndex = 0;
        examSubmitted = false;
        examReviewMode = false;
        lastExamResults = null;

        els.examArea.hidden = true;
        els.testResults.hidden = true;
        els.testConfiguration.hidden = false;

        els.testConfiguration.scrollIntoView({
            behavior: "smooth",
            block: "center"
        });
    }

    /* =====================================================
       EVENT LISTENERS
       ===================================================== */

    function attachEvents() {
        createSelectedFilesPanel();

        els.fileInput?.addEventListener(
            "change",
            async event => {
                await handleFiles(event.target.files);
                event.target.value = "";
            }
        );

        els.folderInput?.addEventListener(
            "change",
            async event => {
                await handleFiles(event.target.files);
                event.target.value = "";
            }
        );

        els.searchForm?.addEventListener(
            "submit",
            performSearch
        );

        els.clearLibraryButton?.addEventListener(
            "click",
            async () => {
                const confirmed = window.confirm(
                    "Clear all documents from this browser's library?"
                );

                if (!confirmed) return;

                try {
                    await deleteAllDocuments();

                    documents = [];
                    renderLibrary();

                    if (els.resultsList) {
                        els.resultsList.innerHTML = `
                            <div class="empty-state">
                                <p>Your search results will appear here.</p>
                            </div>
                        `;
                    }

                    if (els.resultCount) {
                        els.resultCount.textContent = "0";
                    }

                    if (els.studyOutput) {
                        els.studyOutput.innerHTML = "";
                    }

                    els.testConfiguration.hidden = true;
                    els.examArea.hidden = true;
                    els.testResults.hidden = true;

                    stopExamTimer();

                    setStatus(els.uploadStatus, "Library cleared.");
                    setStatus(
                        els.studyStatus,
                        "Select a document to begin."
                    );

                    setSemanticStatus("", false);
                } catch (error) {
                    console.error(error);

                    setStatus(
                        els.uploadStatus,
                        "Could not clear the library.",
                        true
                    );
                }
            }
        );

        els.libraryList?.addEventListener(
            "change",
            event => {
                const checkbox = event.target.closest(
                    "[data-select-library-doc]"
                );

                if (!checkbox || !els.studyDocument) return;

                const option = Array.from(
                    els.studyDocument.options
                ).find(item =>
                    item.value === checkbox.value
                );

                if (option) {
                    option.selected = checkbox.checked;
                }

                updateSelectedDocumentsDisplay();

                const selected = getSelectedDocuments();

                setStatus(
                    els.studyStatus,
                    `${selected.length} document(s) selected.`
                );
            }
        );

        els.libraryList?.addEventListener(
            "click",
            event => {
                const openButton = event.target.closest(
                    "[data-open-file]"
                );

                const studyButton = event.target.closest(
                    "[data-study-doc]"
                );

                if (openButton) {
                    openFile(openButton.dataset.openFile);
                }

                if (studyButton) {
                    selectDocumentForStudy(
                        studyButton.dataset.studyDoc
                    );
                }
            }
        );

        els.resultsList?.addEventListener(
            "click",
            event => {
                const button = event.target.closest(
                    "[data-study-doc]"
                );

                if (button) {
                    selectDocumentForStudy(
                        button.dataset.studyDoc
                    );
                }
            }
        );

        els.studyDocument?.addEventListener(
            "change",
            () => {
                const selected = getSelectedDocuments();

                if (els.customTopic) {
                    els.customTopic.value =
                        selected.length === 1
                            ? selected[0].notes || ""
                            : "";
                }

                updateSelectedDocumentsDisplay();

                setStatus(
                    els.studyStatus,
                    `${selected.length} document(s) selected.`
                );
            }
        );

        els.summarizeButton?.addEventListener(
            "click",
            () => runStudyAction("summary")
        );

        els.topicsButton?.addEventListener(
            "click",
            () => runStudyAction("topics")
        );

        els.testButton?.addEventListener(
            "click",
            showTestConfiguration
        );

        els.saveTopicButton?.addEventListener(
            "click",
            saveAdditionalInformation
        );

        els.beginTestButton?.addEventListener(
            "click",
            beginTest
        );

        els.previousQuestionButton?.addEventListener(
            "click",
            () => goToQuestion(currentQuestionIndex - 1)
        );

        els.nextQuestionButton?.addEventListener(
            "click",
            () => goToQuestion(currentQuestionIndex + 1)
        );

        els.questionPalette?.addEventListener(
            "click",
            event => {
                const button = event.target.closest(
                    "[data-question-index]"
                );

                if (button) {
                    goToQuestion(
                        Number(button.dataset.questionIndex)
                    );
                }
            }
        );

        els.questionContainer?.addEventListener(
            "change",
            () => {
                saveCurrentAnswer();
                renderQuestionPalette();
            }
        );

        els.questionContainer?.addEventListener(
            "input",
            event => {
                if (event.target.id === "descriptiveAnswer") {
                    const question =
                        examQuestions[currentQuestionIndex];

                    if (question) {
                        question.userAnswer = event.target.value;
                        renderQuestionPalette();
                    }
                }
            }
        );

        els.submitTestButton?.addEventListener(
            "click",
            () => submitExam(false)
        );

        els.reviewTestButton?.addEventListener(
            "click",
            reviewExam
        );

        els.newTestButton?.addEventListener(
            "click",
            startNewTest
        );
    }

    /* =====================================================
       START APPLICATION
       ===================================================== */

    async function init() {
        attachEvents();

        try {
            db = await openDatabase();
            documents = await getAllDocuments();

            renderLibrary();

            setStatus(
                els.uploadStatus,
                `Library ready. ${documents.length} document(s) loaded.`
            );

            updateSelectedDocumentsDisplay();
        } catch (error) {
            console.error(
                "DocuFind AI database error:",
                error
            );

            setStatus(
                els.uploadStatus,
                "Could not open the browser library. Try refreshing the page.",
                true
            );
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener(
            "DOMContentLoaded",
            init
        );
    } else {
        init();
    }
})();
