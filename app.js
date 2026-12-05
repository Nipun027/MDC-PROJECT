
/* =========================================================
   DOCUFIND AI — APP.JS
   Local document processing and examination system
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
    let examAnswers = {};
    let examTimerInterval = null;
    let examTimeRemaining = 0;
    let examSubmitted = false;
    let examReviewMode = false;

    /* =====================================================
       GENERAL HELPERS
       ===================================================== */

    function setStatus(element, message, isError = false) {
        if (!element) return;

        element.textContent = message;
        element.style.color = isError ? "#b91c1c" : "";
    }

    function escapeHTML(value = "") {
        return String(value).replace(/[&<>"']/g, (character) => ({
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
            (doc) => String(doc.id) === String(id)
        );
    }

    function getSelectedDocuments() {
        if (!els.studyDocument) return [];

        const selectedIds = Array.from(
            els.studyDocument.selectedOptions
        ).map((option) => option.value);

        return selectedIds
            .map(getDocumentById)
            .filter(Boolean);
    }

    function getCombinedStudyText(selectedDocuments) {
        return selectedDocuments.map((doc) => {
            const notes = doc.notes
                ? `\nAdditional notes:\n${doc.notes}`
                : "";

            return `
SOURCE DOCUMENT: ${doc.name}

${doc.text || ""}

${notes}
            `.trim();
        }).join("\n\n--------------------------------\n\n");
    }

    /* =====================================================
       INDEXEDDB
       ===================================================== */

    function openDatabase() {
        return new Promise((resolve, reject) => {
            if (!window.indexedDB) {
                reject(new Error("This browser does not support IndexedDB."));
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

            request.onsuccess = () => {
                resolve(request.result || []);
            };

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
       FILE TEXT EXTRACTION
       ===================================================== */

    async function extractPDF(file) {
        if (!window.pdfjsLib) {
            throw new Error("PDF.js did not load. Refresh the website.");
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

            const pageText = content.items
                .map((item) => item.str || "")
                .join(" ");

            pages.push(pageText);
        }

        return pages.join("\n\n");
    }

    async function extractDOCX(file) {
        if (!window.mammoth) {
            throw new Error("DOCX support did not load.");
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

        return file.text();
    }

    /* =====================================================
       LIBRARY RENDERING
       ===================================================== */

    function renderLibrary() {
        if (!els.libraryList) return;

        els.documentCount.textContent = String(documents.length);

        if (!documents.length) {
            els.libraryList.innerHTML = `
                <div class="empty-state">
                    <h4>Your library is empty</h4>
                    <p>Select documents above to start building your library.</p>
                </div>
            `;

            refreshStudyDocumentOptions();
            return;
        }

        els.libraryList.innerHTML = documents.map((doc) => {
            const isPDF = getExtension(doc.name) === "pdf";

            return `
                <article class="library-item">
                    <div class="library-item-info">
                        <h4>${escapeHTML(doc.name)}</h4>

                        <p>
                            <strong>Source:</strong>
                            ${escapeHTML(doc.path || doc.name)}
                        </p>

                        <p>
                            ${(doc.text || "").length.toLocaleString()}
                            characters indexed
                        </p>
                    </div>

                    <div class="library-item-actions">
                        ${
                            isPDF
                                ? `
                                    <button
                                        type="button"
                                        class="button button-secondary"
                                        data-open-pdf="${escapeHTML(doc.id)}"
                                    >
                                        Open PDF
                                    </button>
                                `
                                : ""
                        }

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

        const previousSelection = Array.from(
            els.studyDocument.selectedOptions
        ).map((option) => option.value);

        els.studyDocument.innerHTML = `
            ${documents.map((doc) => `
                <option value="${escapeHTML(doc.id)}">
                    ${escapeHTML(doc.name)}
                </option>
            `).join("")}
        `;

        Array.from(els.studyDocument.options).forEach((option) => {
            option.selected = previousSelection.includes(option.value);
        });
    }

    /* =====================================================
       UPLOAD DOCUMENTS
       ===================================================== */

    async function handleFiles(fileList) {
        const files = Array.from(fileList || []);

        if (!files.length) return;

        const supported = [
            "pdf",
            "docx",
            "txt",
            "md",
            "csv",
            "json",
            "html",
            "htm",
            "log"
        ];

        let added = 0;
        let skipped = 0;
        let failed = 0;

        setStatus(
            els.uploadStatus,
            `Processing ${files.length} document(s)...`
        );

        for (const file of files) {
            const extension = getExtension(file.name);

            if (!supported.includes(extension)) {
                skipped++;
                continue;
            }

            try {
                const path = file.webkitRelativePath || file.name;

                const existing = documents.find(
                    (doc) =>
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
                    file: extension === "pdf" ? file : null,
                    notes: "",
                    addedAt: new Date().toISOString()
                };

                await saveDocument(documentData);

                documents.push(documentData);
                added++;

            } catch (error) {
                console.error(
                    "Document processing error:",
                    file.name,
                    error
                );

                failed++;
            }
        }

        renderLibrary();

        let message = `Finished. Added ${added} document(s).`;

        if (skipped) {
            message += ` Skipped ${skipped}.`;
        }

        if (failed) {
            message += ` Failed ${failed}.`;
        }

        setStatus(els.uploadStatus, message, failed > 0);
    }

    /* =====================================================
       OPEN EXISTING PDF
       ===================================================== */

    function openPDF(documentId) {
        const doc = getDocumentById(documentId);

        if (!doc || !doc.file) {
            setStatus(
                els.uploadStatus,
                "The original PDF is not stored in this browser. Upload it again to open it.",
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
       DOCUMENT SEARCH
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
            els.contentSearch?.checked !== false &&
            content.includes(normalizedQuery)
        ) {
            score += 6;
        }

        for (const word of words) {
            if (title.includes(word)) {
                score += 3;
            }

            if (
                els.contentSearch?.checked !== false &&
                content.includes(word)
            ) {
                score += 1;
            }
        }

        if (els.fuzzySearch?.checked && score === 0) {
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

    function renderSearchResults(results, query) {
        els.resultCount.textContent = String(results.length);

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
                        <strong>Keyword relevance score:</strong>
                        ${score}
                    </p>

                    <p>${escapeHTML(snippet)}</p>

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

    function performSearch(event) {
        if (event) event.preventDefault();

        const query = els.searchInput.value.trim();

        if (!query) {
            setStatus(
                els.searchMessage,
                "Enter a search term to get started."
            );

            els.resultsList.innerHTML = `
                <div class="empty-state">
                    <p>Your search results will appear here.</p>
                </div>
            `;

            els.resultCount.textContent = "0";
            return;
        }

        const results = documents
            .map((doc) => ({
                doc,
                score: scoreDocument(doc, query)
            }))
            .filter((item) => item.score > 0)
            .sort((a, b) => b.score - a.score);

        setStatus(
            els.searchMessage,
            `Search completed. Found ${results.length} document(s).`
        );

        renderSearchResults(results, query);
    }

    /* =====================================================
       STUDY TEXT PROCESSING
       ===================================================== */

    function getSentences(text) {
        return String(text || "")
            .replace(/\r/g, " ")
            .replace(/\s+/g, " ")
            .split(/(?<=[.!?])\s+/)
            .map((sentence) => sentence.trim())
            .filter((sentence) => sentence.length > 30);
    }

    function getWords(text) {
        return String(text || "")
            .toLowerCase()
            .match(/[a-z][a-z'-]{2,}/g) || [];
    }

    const STOP_WORDS = new Set([
        "the", "and", "for", "are", "but", "not", "you",
        "all", "any", "can", "had", "her", "was", "one",
        "our", "out", "day", "get", "has", "him", "his",
        "how", "its", "may", "new", "now", "old", "see",
        "two", "who", "boy", "did", "she", "use", "way",
        "with", "this", "that", "from", "have", "were",
        "been", "their", "there", "which", "when", "what",
        "where", "will", "would", "could", "should", "about",
        "into", "also", "than", "then", "these", "those",
        "such", "your", "they", "them", "each", "only",
        "more", "some", "very", "because", "while", "using",
        "used", "being", "through", "between", "after",
        "before", "under", "over", "both", "other", "same",
        "therefore", "however", "within", "without"
    ]);

    function getImportantWords(text) {
        const frequency = new Map();

        for (const word of getWords(text)) {
            if (STOP_WORDS.has(word)) continue;

            frequency.set(
                word,
                (frequency.get(word) || 0) + 1
            );
        }

        return [...frequency.entries()]
            .sort((a, b) => b[1] - a[1]);
    }

    /* =====================================================
       LOCAL SUMMARY GENERATION
       ===================================================== */

    function summarizeText(text) {
        const sentences = getSentences(text);

        if (!sentences.length) {
            return text.slice(0, 1500) ||
                "No readable text was extracted.";
        }

        const detail = els.studyDetail.value;

        const sentenceCount = {
            short: 5,
            medium: 12,
            long: 25
        }[detail] || 12;

        const importantWords = new Set(
            getImportantWords(text)
                .slice(0, 15)
                .map(([word]) => word)
        );

        const scored = sentences.map((sentence, index) => {
            const words = getWords(sentence);

            let score = 0;

            for (const word of words) {
                if (importantWords.has(word)) {
                    score++;
                }
            }

            if (index === 0) score += 2;

            return {
                sentence,
                index,
                score
            };
        });

        const selected = scored
            .sort((a, b) => b.score - a.score)
            .slice(0, sentenceCount)
            .sort((a, b) => a.index - b.index);

        return selected.map((item, index) => {
            return `${index + 1}. ${item.sentence}`;
        }).join("\n\n");
    }

    /* =====================================================
       EXAM TOPIC IDENTIFICATION
       ===================================================== */

    function findExamTopics(text) {
        const words = getImportantWords(text);

        if (!words.length) {
            return "No recurring topics were detected.";
        }

        return words
            .slice(0, 20)
            .map(([word, count], index) => {
                return `${index + 1}. ${word} — mentioned ${count} time(s)`;
            })
            .join("\n");
    }

    /* =====================================================
       STUDY OUTPUT
       ===================================================== */

    function showStudyOutput(title, content, selectedDocuments) {
        const sourceNames = selectedDocuments
            .map((doc) => doc.name)
            .join(", ");

        els.studyOutput.innerHTML = `
            <h4>${escapeHTML(title)}</h4>

            <p>
                <strong>Source documents:</strong>
                ${escapeHTML(sourceNames)}
            </p>

            <pre>${escapeHTML(content)}</pre>
        `;
    }

    function runStudyAction(action) {
        const selectedDocuments = getSelectedDocuments();

        if (!selectedDocuments.length) {
            setStatus(
                els.studyStatus,
                "Select at least one document first.",
                true
            );
            return;
        }

        const text = getCombinedStudyText(selectedDocuments);

        if (!text.trim()) {
            setStatus(
                els.studyStatus,
                "The selected documents contain no readable text.",
                true
            );
            return;
        }

        if (action === "summary") {
            showStudyOutput(
                "Document Summary",
                summarizeText(text),
                selectedDocuments
            );
        }

        if (action === "topics") {
            showStudyOutput(
                "Important / Recurring Exam Topics",
                findExamTopics(text),
                selectedDocuments
            );
        }

        setStatus(
            els.studyStatus,
            `Study material generated from ${selectedDocuments.length} document(s).`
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
                "Select at least one document first.",
                true
            );
            return;
        }

        const notes = els.customTopic.value.trim();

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
                "Could not save the notes.",
                true
            );
        }
    }

    function selectDocumentForStudy(documentId) {
        const doc = getDocumentById(documentId);

        if (!doc) return;

        Array.from(els.studyDocument.options).forEach((option) => {
            option.selected = option.value === String(documentId);
        });

        els.customTopic.value = doc.notes || "";

        setStatus(
            els.studyStatus,
            `Selected ${doc.name}.`
        );

        els.studyOutput.innerHTML = "";

        els.studySection?.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });
    }

    /* =====================================================
       QUESTION GENERATION HELPERS
       ===================================================== */

    function shuffleArray(array) {
        const result = [...array];

        for (let i = result.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));

            [result[i], result[j]] = [
                result[j],
                result[i]
            ];
        }

        return result;
    }

    function createMCQQuestions(sentences, importantWords) {
        const questions = [];

        const usableWords = importantWords
            .map(([word]) => word)
            .filter((word) => word.length >= 4);

        for (const sentence of shuffleArray(sentences)) {
            if (questions.length >= 30) break;

            const sentenceWords = getWords(sentence);

            const target = sentenceWords.find((word) => {
                return (
                    usableWords.includes(word) &&
                    word.length >= 4
                );
            });

            if (!target) continue;

            const escapedTarget = target.replace(
                /[.*+?^${}()|[\]\\]/g,
                "\\$&"
            );

            const blankSentence = sentence.replace(
                new RegExp(`\\b${escapedTarget}\\b`, "i"),
                "________"
            );

            const distractors = shuffleArray(
                usableWords.filter((word) => word !== target)
            ).slice(0, 3);

            if (distractors.length < 3) continue;

            const options = shuffleArray([
                target,
                ...distractors
            ]);

            questions.push({
                type: "mcq",
                text: `Complete the statement based on the document:\n${blankSentence}`,
                options,
                correctAnswer: target,
                marks: 1,
                explanation: `The source document states: ${sentence}`
            });
        }

        return questions;
    }

    function createStatementQuestions(sentences, importantWords) {
        const questions = [];

        const vocabulary = importantWords
            .map(([word]) => word)
            .filter((word) => word.length >= 4);

        for (const sentence of shuffleArray(sentences)) {
            if (questions.length >= 30) break;

            const sentenceWords = getWords(sentence);

            const target = sentenceWords.find((word) => {
                return vocabulary.includes(word);
            });

            if (!target) continue;

            const makeFalse = Math.random() < 0.5;

            let statement = sentence;
            let correctAnswer = "True";

            if (makeFalse) {
                const replacement = shuffleArray(
                    vocabulary.filter((word) => {
                        return !sentenceWords.includes(word);
                    })
                )[0];

                if (!replacement) continue;

                const escapedTarget = target.replace(
                    /[.*+?^${}()|[\]\\]/g,
                    "\\$&"
                );

                statement = sentence.replace(
                    new RegExp(`\\b${escapedTarget}\\b`, "i"),
                    replacement
                );

                correctAnswer = "False";
            }

            questions.push({
                type: "statement",
                text: `Decide whether this statement is True or False:\n"${statement}"`,
                options: ["True", "False"],
                correctAnswer,
                marks: 1,
                explanation: `Source document statement: ${sentence}`
            });
        }

        return questions;
    }

    function createShortQuestions(sentences) {
        return shuffleArray(sentences)
            .slice(0, 20)
            .map((sentence) => ({
                type: "short",
                text: `Explain the following concept in your own words:\n${sentence}`,
                correctAnswer: null,
                marks: 3,
                explanation: `Reference from the source: ${sentence}`
            }));
    }

    function createLongQuestions(sentences) {
        return shuffleArray(sentences)
            .slice(0, 20)
            .map((sentence) => ({
                type: "long",
                text: `Write a detailed explanation of the following topic. Include its meaning, important points and relevant examples:\n${sentence}`,
                correctAnswer: null,
                marks: 5,
                explanation: `Reference from the source: ${sentence}`
            }));
    }

    function generateExamQuestions(text, mode, count) {
        const sentences = getSentences(text);

        if (sentences.length < 3) {
            throw new Error(
                "Not enough readable text. Select a document with more content."
            );
        }

        const importantWords = getImportantWords(text);

        let mcqs = createMCQQuestions(
            sentences,
            importantWords
        );

        let statements = createStatementQuestions(
            sentences,
            importantWords
        );

        let shorts = createShortQuestions(sentences);
        let longs = createLongQuestions(sentences);

        if (mode === "mcq") {
            return shuffleArray(mcqs).slice(0, count);
        }

        if (mode === "statement") {
            return shuffleArray(statements).slice(0, count);
        }

        const mixedQuestions = [];

        const types = [
            "mcq",
            "statement",
            "short",
            "long"
        ];

        const pools = {
            mcq: shuffleArray(mcqs),
            statement: shuffleArray(statements),
            short: shuffleArray(shorts),
            long: shuffleArray(longs)
        };

        let typeIndex = 0;

        while (mixedQuestions.length < count) {
            let found = false;

            for (let attempt = 0; attempt < types.length; attempt++) {
                const type = types[typeIndex % types.length];

                typeIndex++;

                if (pools[type].length) {
                    mixedQuestions.push(pools[type].shift());
                    found = true;
                    break;
                }
            }

            if (!found) break;
        }

        return mixedQuestions;
    }

    /* =====================================================
       TEST CONFIGURATION
       ===================================================== */

    function prepareTest() {
        const selectedDocuments = getSelectedDocuments();

        if (!selectedDocuments.length) {
            setStatus(
                els.studyStatus,
                "Select at least one document before creating a test.",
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
                "Select documents before beginning the test.",
                true
            );
            return;
        }

        const text = getCombinedStudyText(selectedDocuments);

        const mode = els.testMode.value;
        const count = Number(els.questionCount.value);
        const duration = Number(els.testDuration.value);

        try {
            examQuestions = generateExamQuestions(
                text,
                mode,
                count
            );

            if (!examQuestions.length) {
                throw new Error(
                    "Could not generate enough questions from these documents."
                );
            }

        } catch (error) {
            setStatus(
                els.studyStatus,
                error.message,
                true
            );
            return;
        }

        currentQuestionIndex = 0;
        examAnswers = {};
        examSubmitted = false;
        examReviewMode = false;

        examTimeRemaining = duration * 60;

        els.testConfiguration.hidden = true;
        els.testResults.hidden = true;
        els.examArea.hidden = false;

        renderQuestion();
        renderQuestionPalette();
        updateExamTimer();

        startExamTimer();

        els.examArea.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });
    }

    /* =====================================================
       EXAM QUESTION RENDERING
       ===================================================== */

    function renderQuestion() {
        const question = examQuestions[currentQuestionIndex];

        if (!question) return;

        const number = currentQuestionIndex + 1;

        els.examProgress.textContent =
            `Question ${number} of ${examQuestions.length}`;

        els.examMarks.textContent =
            `${question.marks} Marks`;

        let content = `
            <span class="question-type">
                ${escapeHTML(question.type.toUpperCase())}
            </span>

            <h4>
                ${escapeHTML(question.text).replace(/\n/g, "<br>")}
            </h4>
        `;

        if (question.type === "mcq" || question.type === "statement") {
            content += question.options.map((option) => {
                const checked =
                    examAnswers[currentQuestionIndex] === option
                        ? "checked"
                        : "";

                return `
                    <label class="question-option">
                        <input
                            type="radio"
                            name="examAnswer"
                            value="${escapeHTML(option)}"
                            ${checked}
                            ${examSubmitted ? "disabled" : ""}
                        >

                        <span>${escapeHTML(option)}</span>
                    </label>
                `;
            }).join("");
        } else {
            const answer = examAnswers[currentQuestionIndex] || "";

            content += `
                <textarea
                    class="question-answer-input"
                    id="descriptiveAnswer"
                    placeholder="Write your answer here..."
                    ${examSubmitted ? "disabled" : ""}
                >${escapeHTML(answer)}</textarea>
            `;
        }

        if (examReviewMode || examSubmitted) {
            const answer = examAnswers[currentQuestionIndex];

            content += `
                <div class="review-item">
                    <p>
                        <strong>Your answer:</strong>
                        ${escapeHTML(answer || "Not answered")}
                    </p>

                    <p>
                        <strong>Reference:</strong>
                        ${escapeHTML(question.explanation)}
                    </p>
                </div>
            `;
        }

        els.questionContainer.innerHTML = content;

        els.previousQuestionButton.disabled =
            currentQuestionIndex === 0;

        els.nextQuestionButton.disabled =
            currentQuestionIndex === examQuestions.length - 1;

        if (examSubmitted) {
            els.submitTestButton.disabled = true;
        }
    }

    function saveCurrentAnswer() {
        if (examSubmitted) return;

        const question = examQuestions[currentQuestionIndex];

        if (!question) return;

        if (question.type === "mcq" || question.type === "statement") {
            const selected = els.questionContainer.querySelector(
                'input[name="examAnswer"]:checked'
            );

            if (selected) {
                examAnswers[currentQuestionIndex] = selected.value;
            } else {
                delete examAnswers[currentQuestionIndex];
            }

        } else {
            const textarea = $("descriptiveAnswer");

            if (textarea) {
                examAnswers[currentQuestionIndex] =
                    textarea.value.trim();
            }
        }

        renderQuestionPalette();
    }

    function renderQuestionPalette() {
        if (!els.questionPalette) return;

        els.questionPalette.innerHTML = examQuestions
            .map((question, index) => {
                const classes = [];

                if (index === currentQuestionIndex) {
                    classes.push("current");
                }

                if (
                    examAnswers[index] &&
                    String(examAnswers[index]).trim()
                ) {
                    classes.push("answered");
                }

                return `
                    <button
                        type="button"
                        class="${classes.join(" ")}"
                        data-question-index="${index}"
                    >
                        ${index + 1}
                    </button>
                `;
            }).join("");
    }

    function goToQuestion(index) {
        if (index < 0 || index >= examQuestions.length) return;

        saveCurrentAnswer();

        currentQuestionIndex = index;

        renderQuestion();
        renderQuestionPalette();
    }

    /* =====================================================
       EXAM TIMER
       ===================================================== */

    function updateExamTimer() {
        const minutes = Math.floor(examTimeRemaining / 60);
        const seconds = examTimeRemaining % 60;

        els.examTimer.textContent =
            `${String(minutes).padStart(2, "0")}:` +
            `${String(seconds).padStart(2, "0")}`;

        if (examTimeRemaining <= 60) {
            els.examTimer.style.background = "#fee2e2";
            els.examTimer.style.color = "#991b1b";
        }
    }

    function startExamTimer() {
        stopExamTimer();

        examTimerInterval = setInterval(() => {
            if (examSubmitted) {
                stopExamTimer();
                return;
            }

            examTimeRemaining--;

            updateExamTimer();

            if (examTimeRemaining <= 0) {
                stopExamTimer();

                window.alert(
                    "Your examination time is over. Your test will now be submitted."
                );

                submitTest(true);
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
       EXAM SUBMISSION AND MARKING
       ===================================================== */

    function calculateResults() {
        let objectiveTotal = 0;
        let objectiveScore = 0;
        let descriptiveTotal = 0;
        let descriptiveAnswered = 0;
        let objectiveAnswered = 0;

        examQuestions.forEach((question, index) => {
            const answer = examAnswers[index];

            if (
                question.type === "mcq" ||
                question.type === "statement"
            ) {
                objectiveTotal += question.marks;

                if (answer) {
                    objectiveAnswered++;
                }

                if (
                    answer &&
                    normalizeText(answer) ===
                    normalizeText(question.correctAnswer)
                ) {
                    objectiveScore += question.marks;
                }

            } else {
                descriptiveTotal += question.marks;

                if (answer && String(answer).trim()) {
                    descriptiveAnswered++;
                }
            }
        });

        return {
            objectiveTotal,
            objectiveScore,
            descriptiveTotal,
            descriptiveAnswered,
            objectiveAnswered,
            totalQuestions: examQuestions.length
        };
    }

    function submitTest(isAutomatic = false) {
        if (examSubmitted) return;

        saveCurrentAnswer();

        const unanswered = examQuestions.filter(
            (_, index) => !examAnswers[index]
        ).length;

        if (
            !isAutomatic &&
            unanswered > 0 &&
            !window.confirm(
                `You have ${unanswered} unanswered question(s). Submit anyway?`
            )
        ) {
            return;
        }

        if (
            !isAutomatic &&
            !window.confirm("Are you sure you want to submit your examination?")
        ) {
            return;
        }

        examSubmitted = true;

        stopExamTimer();

        const results = calculateResults();

        showTestResults(results);

        els.examArea.hidden = true;
        els.testResults.hidden = false;

        els.testResults.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });
    }

    function showTestResults(results) {
        const percentage = results.objectiveTotal > 0
            ? Math.round(
                results.objectiveScore /
                results.objectiveTotal * 100
            )
            : null;

        els.testResultContent.innerHTML = `
            <div class="result-stat">
                <span>Automatically evaluated objective marks</span>
                <strong>
                    ${results.objectiveScore} /
                    ${results.objectiveTotal}
                </strong>
            </div>

            <div class="result-stat">
                <span>Objective percentage</span>
                <strong>
                    ${percentage === null ? "Not available" : percentage + "%"}
                </strong>
            </div>

            <div class="result-stat">
                <span>Descriptive questions answered</span>
                <strong>
                    ${results.descriptiveAnswered}
                </strong>
            </div>

            <div class="result-stat">
                <span>Descriptive marks awaiting manual evaluation</span>
                <strong>
                    ${results.descriptiveTotal}
                </strong>
            </div>

            <div class="result-stat">
                <span>Objective questions answered</span>
                <strong>
                    ${results.objectiveAnswered}
                </strong>
            </div>

            <div class="result-stat">
                <span>Total questions</span>
                <strong>
                    ${results.totalQuestions}
                </strong>
            </div>

            <p class="field-help">
                Descriptive answers are not automatically graded.
                Review them against the source material and evaluate them manually.
            </p>
        `;
    }

    /* =====================================================
       ANSWER REVIEW
       ===================================================== */

    function reviewTest() {
        if (!examSubmitted) return;

        examReviewMode = true;
        currentQuestionIndex = 0;

        els.testResults.hidden = true;
        els.examArea.hidden = false;

        els.examHeader?.scrollIntoView?.({
            behavior: "smooth"
        });

        renderQuestion();
        renderQuestionPalette();

        els.examArea.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });
    }

    function startNewTest() {
        stopExamTimer();

        examQuestions = [];
        examAnswers = {};
        currentQuestionIndex = 0;
        examSubmitted = false;
        examReviewMode = false;

        els.testResults.hidden = true;
        els.examArea.hidden = true;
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

        els.fileInput?.addEventListener("change", async (event) => {
            await handleFiles(event.target.files);
            event.target.value = "";
        });

        els.folderInput?.addEventListener("change", async (event) => {
            await handleFiles(event.target.files);
            event.target.value = "";
        });

        els.searchForm?.addEventListener(
            "submit",
            performSearch
        );

        els.clearLibraryButton?.addEventListener(
            "click",
            async () => {
                const confirmed = window.confirm(
                    "Clear all documents from this browser's library? This cannot be undone."
                );

                if (!confirmed) return;

                try {
                    stopExamTimer();

                    await deleteAllDocuments();

                    documents = [];

                    renderLibrary();

                    els.resultsList.innerHTML = `
                        <div class="empty-state">
                            <p>Your search results will appear here.</p>
                        </div>
                    `;

                    els.resultCount.textContent = "0";
                    els.studyOutput.innerHTML = "";
                    els.customTopic.value = "";

                    els.testConfiguration.hidden = true;
                    els.examArea.hidden = true;
                    els.testResults.hidden = true;

                    setStatus(els.uploadStatus, "Library cleared.");

                    setStatus(
                        els.studyStatus,
                        "Select a document to begin."
                    );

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

        els.libraryList?.addEventListener("click", (event) => {
            const openButton = event.target.closest("[data-open-pdf]");
            const studyButton = event.target.closest("[data-study-doc]");

            if (openButton) {
                openPDF(openButton.dataset.openPdf);
            }

            if (studyButton) {
                selectDocumentForStudy(
                    studyButton.dataset.studyDoc
                );
            }
        });

        els.resultsList?.addEventListener("click", (event) => {
            const button = event.target.closest("[data-study-doc]");

            if (button) {
                selectDocumentForStudy(
                    button.dataset.studyDoc
                );
            }
        });

        els.studyDocument?.addEventListener("change", () => {
            const selected = getSelectedDocuments();

            els.customTopic.value = selected.length === 1
                ? selected[0].notes || ""
                : "";

            setStatus(
                els.studyStatus,
                selected.length
                    ? `${selected.length} document(s) selected.`
                    : "Select a document to begin."
            );
        });

        els.summarizeButton?.addEventListener("click", () => {
            runStudyAction("summary");
        });

        els.topicsButton?.addEventListener("click", () => {
            runStudyAction("topics");
        });

        els.saveTopicButton?.addEventListener(
            "click",
            saveAdditionalInformation
        );

        els.testButton?.addEventListener(
            "click",
            prepareTest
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

        els.submitTestButton?.addEventListener(
            "click",
            () => submitTest(false)
        );

        els.questionContainer?.addEventListener(
            "change",
            (event) => {
                if (
                    event.target.matches('input[name="examAnswer"]')
                ) {
                    saveCurrentAnswer();
                }
            }
        );

        els.questionContainer?.addEventListener(
            "input",
            (event) => {
                if (event.target.id === "descriptiveAnswer") {
                    examAnswers[currentQuestionIndex] =
                        event.target.value;
                    renderQuestionPalette();
                }
            }
        );

        els.questionPalette?.addEventListener(
            "click",
            (event) => {
                const button = event.target.closest(
                    "[data-question-index]"
                );

                if (!button) return;

                goToQuestion(
                    Number(button.dataset.questionIndex)
                );
            }
        );

        els.reviewTestButton?.addEventListener(
            "click",
            reviewTest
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

        } catch (error) {
            console.error(
                "DocuFind AI database error:",
                error
            );

            setStatus(
                els.uploadStatus,
                "Could not open the browser library. Try refreshing the website.",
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
