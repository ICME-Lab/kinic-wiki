// Where: mobile/ios/KinicTests/AskAIModelTests.swift
// What: End-to-end conversational routing, grounded search, call-order, and persistence tests.
// Why: Direct answers must bypass retrieval while database answers remain source-validated.

import Foundation
import Testing
@testable import Kinic

@MainActor
struct AskAIModelTests {
    @Test
    func workerOverviewSendsImmediatelyAndPersistsVerifiedResult() async throws {
        let provider = AskAIKnowledgeProviderStub(sources: [])
        provider.usesWorkerAskAI = true
        provider.workerResult = AskAIWorkerResult(
            kind: "grounded_answer",
            answer: "このDBには設計メモがあります。",
            sources: [
                AskAISource(
                    id: "citation",
                    path: "/Knowledge/overview.md",
                    excerpt: "設計メモ",
                    score: 0,
                    matchReasons: []
                )
            ],
            trace: AssistantRetrievalTrace(
                route: "database_overview",
                calls: 3,
                characters: 4000,
                inventoryObserved: 24,
                inventoryTruncated: false,
                readCount: 2,
                jevRouteDurationMs: 80,
                jevRerankDurationMs: 0
            ),
            insufficient: false
        )
        let client = AskAICompletionStub(responses: [])
        let store = AskAIStoreStub()
        let model = AskAIModel(
            knowledgeProvider: provider,
            client: client,
            store: store
        )
        await model.load()
        model.draft = "これどんな内容がある？"
        model.send()
        #expect(model.isGenerating)
        try await waitUntilFinished(model)

        #expect(await client.callCount == 0)
        #expect(model.messages.last?.text == "このDBには設計メモがあります。")
        #expect(model.messages.last?.sources.first?.path == "/Knowledge/overview.md")
        #expect(model.messages.last?.trace.contains { $0.title == "Scanned 24 notes" } == true)
        #expect(await store.savedConversations.first?.messages.last?.text == "このDBには設計メモがあります。")
    }

    @Test
    func retryReusesFailedWorkerTurnAndKeepsNextDraft() async throws {
        let previousMessages = [
            AskAIMessage(role: .user, text: "Earlier question"),
            AskAIMessage(role: .assistant, text: "Earlier answer")
        ]
        let conversation = AskAIConversation(databaseId: "db_test", databaseTitle: "Test DB", messages: previousMessages)
        let provider = AskAIKnowledgeProviderStub(sources: [])
        provider.usesWorkerAskAI = true
        var questions: [String] = []
        provider.onWorkerAnswer = { question in
            questions.append(question)
            if questions.count == 1 {
                throw AssistantHTTPError(status: 503, code: "deepseek_unavailable", confirmedTurnFailure: true)
            }
            return AskAIWorkerResult(kind: "conversation", answer: "Recovered answer", sources: [], trace: nil, insufficient: false)
        }
        let store = AskAIStoreStub(savedConversations: [conversation])
        let model = AskAIModel(knowledgeProvider: provider, client: AskAICompletionStub(responses: []), store: store)
        await model.load()
        model.draft = "Question to retry"
        model.send()
        try await waitUntilFinished(model)
        try await waitForSavedMessage(store, state: .failed)
        let failedTurn = try #require(model.messages.last)
        let messageIDs = model.messages.map(\.id)

        model.draft = "Next draft"
        #expect(model.retryableAssistantID == failedTurn.id)
        model.retryFailedAnswer(failedTurn.id)
        #expect(model.retryableAssistantID == nil)
        model.retryFailedAnswer(failedTurn.id)
        try await waitUntilFinished(model)
        try await waitForSavedMessage(store, state: .complete)

        #expect(questions == ["Question to retry", "Question to retry"])
        #expect(provider.receivedWorkerHistory == [previousMessages, previousMessages])
        #expect(model.messages.map(\.id) == messageIDs)
        #expect(model.messages.map(\.text) == ["Earlier question", "Earlier answer", "Question to retry", "Recovered answer"])
        #expect(model.draft == "Next draft")
        #expect(await store.savedConversations.first?.messages == model.messages)
    }

    @Test(arguments: [true, false])
    func retryIsUnavailableWhenWorkerSubmissionIsUnconfirmed(timesOut: Bool) async throws {
        let provider = AskAIKnowledgeProviderStub(sources: [])
        provider.usesWorkerAskAI = true
        provider.onWorkerAnswer = { _ in
            if timesOut { throw URLError(.timedOut) }
            throw AssistantHTTPError(status: 503, code: "deepseek_unavailable")
        }
        let model = AskAIModel(
            knowledgeProvider: provider,
            client: AskAICompletionStub(responses: []),
            store: AskAIStoreStub()
        )
        await model.load()
        model.draft = "Question with unknown outcome"
        model.send()
        try await waitUntilFinished(model)
        let failedTurn = try #require(model.messages.last)
        #expect(failedTurn.state == .failed)
        #expect(model.retryableAssistantID == nil)

        model.retryFailedAnswer(failedTurn.id)

        #expect(!model.isGenerating)
        #expect(model.messages.last == failedTurn)
    }

    @Test
    func stoppingWhileControlConnectsCancelsUnsentQuestion() async throws {
        let conversation = AssistantConversationModel(configuration: .preview)
        conversation.loadScreenshotFixture()
        let conversationID = conversation.snapshot?.id
        let provider = AskAIKnowledgeProviderStub(sources: [])
        provider.usesWorkerAskAI = true
        provider.onWorkerAnswer = { question in
            _ = try await conversation.askText(question)
            Issue.record("A stopped question must not produce an answer")
            throw AskAIKnowledgeError.workerUnavailable
        }
        provider.onCancelWorker = { try await conversation.cancelQuestionAndWait() }
        let model = AskAIModel(
            knowledgeProvider: provider,
            client: AskAICompletionStub(responses: []),
            store: AskAIStoreStub()
        )
        await model.load()
        // Repeat on the same conversation to catch stale cancellation state.
        for question in ["First question", "Second question"] {
            model.draft = question
            model.send()
            for _ in 0..<100 where !conversation.busy {
                try await Task.sleep(for: .milliseconds(10))
            }
            #expect(conversation.busy)
            #expect(!conversation.controlReady)
            model.cancelGeneration() // The Stop button's actual entry point.
            try await waitUntilFinished(model)
            for _ in 0..<100 where conversation.busy {
                try await Task.sleep(for: .milliseconds(10))
            }
            #expect(!conversation.busy)
            #expect(model.messages.last?.text == "Generation stopped.")
            #expect(model.errorMessage == nil)
            #expect(!model.isSynchronizingWorker)
            #expect(conversation.snapshot?.id == conversationID)
        }
        #expect(provider.cancelWorkerCallCount == 2)
    }

    @Test
    func stoppingWorkerGenerationWaitsForRemoteCancellation() async throws {
        let provider = AskAIKnowledgeProviderStub(sources: [])
        provider.usesWorkerAskAI = true
        provider.workerDelay = .seconds(60)
        provider.workerResult = AskAIWorkerResult(
            kind: "conversation",
            answer: "Late answer",
            sources: [],
            trace: nil,
            insufficient: false
        )
        let model = AskAIModel(
            knowledgeProvider: provider,
            client: AskAICompletionStub(responses: []),
            store: AskAIStoreStub()
        )
        await model.load()
        model.draft = "Keep working"
        model.send()
        #expect(model.isGenerating)

        model.cancelGeneration()
        try await waitUntilFinished(model)

        #expect(provider.cancelWorkerCallCount == 1)
        #expect(model.messages.last?.text == "Generation stopped.")
        #expect(!model.isSynchronizingWorker)
    }

    @Test
    func failedWorkerEndKeepsCurrentConversationUntilRetrySucceeds() async throws {
        let provider = AskAIKnowledgeProviderStub(sources: [])
        provider.usesWorkerAskAI = true
        provider.endWorkerError = AskAIKnowledgeProviderStubError.injected
        let model = AskAIModel(
            knowledgeProvider: provider,
            client: AskAICompletionStub(responses: []),
            store: AskAIStoreStub()
        )
        await model.load()
        let originalID = try #require(model.currentConversation?.id)

        model.newConversation()
        try await waitForWorkerSynchronization(model)

        #expect(model.currentConversation?.id == originalID)
        #expect(provider.endWorkerCallCount == 1)
        #expect(model.errorMessage?.contains("could not be ended") == true)

        provider.endWorkerError = nil
        model.newConversation()
        try await waitForWorkerSynchronization(model)

        #expect(model.currentConversation?.id != originalID)
        #expect(provider.endWorkerCallCount == 2)
    }

    @Test
    func currentSourcesUsesOnlyLatestCompletedAssistantSources() {
        let previousSource = contextSource(id: "S1").source
        let latestSource = contextSource(id: "S2").source
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: AskAICompletionStub(responses: []),
            store: AskAIStoreStub()
        )
        model.currentConversation = AskAIConversation(
            databaseId: "db_test",
            databaseTitle: "Test DB",
            messages: [
                AskAIMessage(role: .assistant, text: "Previous", sources: [previousSource]),
                AskAIMessage(role: .assistant, text: "Latest", sources: [latestSource])
            ]
        )

        #expect(model.currentSources == [latestSource])
    }

    @Test(arguments: [
        AskAIMessageState.generating,
        AskAIMessageState.failed,
        AskAIMessageState.insufficient
    ])
    func currentSourcesDoesNotFallBackFromAnIncompleteLatestAssistant(
        _ latestState: AskAIMessageState
    ) {
        let previousSource = contextSource(id: "S1").source
        let latestCandidate = contextSource(id: "S2").source
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: AskAICompletionStub(responses: []),
            store: AskAIStoreStub()
        )
        model.currentConversation = AskAIConversation(
            databaseId: "db_test",
            databaseTitle: "Test DB",
            messages: [
                AskAIMessage(role: .assistant, text: "Previous", sources: [previousSource]),
                AskAIMessage(
                    role: .assistant,
                    text: "Latest",
                    state: latestState,
                    sources: [latestCandidate]
                )
            ]
        )

        #expect(model.currentSources.isEmpty)
    }

    @Test
    func successfulQuestionCallsChatExactlyTwiceAndPublishesValidatedAnswer() async throws {
        let source = contextSource()
        let knowledge = AskAIKnowledgeProviderStub(sources: [source])
        knowledge.askAIOutputLanguage = .portuguese
        let client = AskAICompletionStub(responses: [
            .value("<mode>search</mode><answer>\nx402 paid api route\nx402 有料 api ルート\n</answer>"),
            .value("<sources>S1</sources><answer>Grounded answer.</answer>")
        ])
        let store = AskAIStoreStub()
        let model = AskAIModel(knowledgeProvider: knowledge, client: client, store: store)
        await model.load()

        model.draft = "x402の有料APIルートは？"
        model.send()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 2)
        let messages = await client.messages
        #expect(messages[0].contains("REQUEST ROUTER AND CONVERSATIONAL RESPONDER"))
        #expect(messages[0].contains("DEFAULT ANSWER LANGUAGE: Portuguese"))
        #expect(messages[1].contains("DATABASE SOURCES"))
        #expect(messages[1].contains("DEFAULT ANSWER LANGUAGE is Portuguese"))
        #expect(knowledge.receivedDatabaseIds == ["db_test"])
        #expect(knowledge.receivedPlans.first?.queries.map(\.text) == [
            "x402 paid api route", "x402 有料 api ルート", "x402", "x402 api"
        ])
        #expect(model.messages.last?.state == .complete)
        #expect(model.messages.last?.text == "Grounded answer.")
        #expect(model.messages.last?.sources == [source.source])
        #expect(model.messages.last?.trace.first?.title == "Searched with 4 queries")
        #expect(model.messages.last?.trace.first?.detail == "x402 paid api route\nx402 有料 api ルート\nx402\nx402 api")
        #expect(model.messages.last?.trace[1].title == "Found 1 candidate note")
        #expect(model.messages.last?.trace[2].title == "Verified 1 matching note")
        #expect(model.messages.last?.trace[3].title == "Used 1 note for answer")
        try await waitForSavedMessage(store, state: .complete)
    }

    @Test
    func snapshotsOutputLanguageForEachQuestion() async throws {
        let knowledge = AskAIKnowledgeProviderStub(sources: [])
        knowledge.askAIOutputLanguage = .japanese
        let client = AskAICompletionStub(responses: [
            .gated("<mode>conversation</mode><answer>最初の回答</answer>"),
            .value("<mode>conversation</mode><answer>Deuxième réponse</answer>")
        ])
        let model = AskAIModel(
            knowledgeProvider: knowledge,
            client: client,
            store: AskAIStoreStub()
        )
        await model.load()

        model.draft = "What is the first answer?"
        model.send()
        knowledge.askAIOutputLanguage = .french
        await client.release()
        try await waitUntilFinished(model)

        model.draft = "What is the second answer?"
        model.send()
        try await waitUntilFinished(model)

        let prompts = await client.messages
        #expect(prompts.count == 2)
        #expect(prompts[0].contains("DEFAULT ANSWER LANGUAGE: Japanese"))
        #expect(!prompts[0].contains("DEFAULT ANSWER LANGUAGE: French"))
        #expect(prompts[1].contains("DEFAULT ANSWER LANGUAGE: French"))
    }

    @Test
    func translationUsesRecentConversationWithoutRetrieval() async throws {
        let prior = AskAIConversation(
            databaseId: "db_test",
            databaseTitle: "Test DB",
            messages: [
                AskAIMessage(role: .user, text: "Write a greeting"),
                AskAIMessage(role: .assistant, text: "Hello, welcome back.")
            ]
        )
        let knowledge = AskAIKnowledgeProviderStub(sources: [contextSource()])
        let client = AskAICompletionStub(responses: [
            .value("<mode>conversation</mode><answer>こんにちは、おかえりなさい。</answer>")
        ])
        let model = AskAIModel(
            knowledgeProvider: knowledge,
            client: client,
            store: AskAIStoreStub(savedConversations: [prior])
        )
        await model.load()

        model.draft = "日本語にして"
        model.send()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 1)
        #expect(knowledge.retrievalCallCount == 0)
        #expect(model.messages.last?.state == .complete)
        #expect(model.messages.last?.text == "こんにちは、おかえりなさい。")
        #expect(model.messages.last?.sources.isEmpty == true)
        #expect(model.messages.last?.trace.isEmpty == true)
        let prompt = await client.messages.first
        #expect(prompt?.contains("ASSISTANT: Hello, welcome back.") == true)
        #expect(prompt?.contains("If the requested content is missing for a transformation, ask the user for it") == true)
    }

    @Test(arguments: [
        "Translate this: The database is offline.",
        "次の文章を要約して: データベースは情報を整理する仕組みです。"
    ])
    func transformationPayloadCanUseConversationWithoutRepair(_ question: String) async throws {
        let knowledge = AskAIKnowledgeProviderStub(sources: [contextSource()])
        let client = AskAICompletionStub(responses: [
            .value("<mode>conversation</mode><answer>Transformed text.</answer>")
        ])
        let model = AskAIModel(knowledgeProvider: knowledge, client: client, store: AskAIStoreStub())
        await model.load()

        model.draft = question
        model.send()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 1)
        #expect(knowledge.retrievalCallCount == 0)
        #expect(model.messages.last?.text == "Transformed text.")
    }

    @Test(arguments: [
        "Does DeepL translate PDFs?",
        "What is a rewrite rule?"
    ])
    func factualQuestionsContainingTransformationWordsCanSearch(_ question: String) async throws {
        let source = contextSource()
        let knowledge = AskAIKnowledgeProviderStub(sources: [source])
        let client = AskAICompletionStub(responses: [
            .value("<mode>search</mode><answer>factual topic\nfactual reference\ntopic</answer>"),
            .value("<sources>S1</sources><answer>Grounded fact.</answer>")
        ])
        let model = AskAIModel(knowledgeProvider: knowledge, client: client, store: AskAIStoreStub())
        await model.load()

        model.draft = question
        model.send()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 2)
        #expect(knowledge.retrievalCallCount == 1)
        #expect(model.messages.last?.text == "Grounded fact.")
    }

    @Test
    func missingDatabaseSelectionDoesNotCreateConversationOrAllowSending() async throws {
        let knowledge = AskAIKnowledgeProviderStub(sources: [contextSource()])
        knowledge.selectedAskAIDatabaseId = ""
        knowledge.selectedAskAIDatabaseTitle = ""
        knowledge.canAskAI = false
        let client = AskAICompletionStub(responses: [])
        let model = AskAIModel(
            knowledgeProvider: knowledge,
            client: client,
            store: AskAIStoreStub()
        )
        await model.load()

        #expect(model.currentConversation == nil)
        model.draft = "What decision did I record?"
        #expect(!model.canSend)
        model.send()

        #expect(await client.callCount == 0)
        #expect(knowledge.retrievalCallCount == 0)
        #expect(model.messages.isEmpty)
    }

    @Test
    func questionLimitKeepsDraftHistoryAndPromptsConsistent() async throws {
        let processedQuestion = String(
            repeating: "x",
            count: AskAIModel.maximumQuestionCharacters
        )
        let client = AskAICompletionStub(responses: [
            .value("<mode>search</mode><answer>question</answer>"),
            .value("<sources>S1</sources><answer>Grounded answer.</answer>")
        ])
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: [contextSource()]),
            client: client,
            store: AskAIStoreStub()
        )
        await model.load()

        model.draft = processedQuestion + "MUST-NOT-BE-SENT"

        #expect(model.draft == processedQuestion)
        #expect(model.remainingQuestionCharacters == 0)

        model.send()
        try await waitUntilFinished(model)

        let prompts = await client.messages
        #expect(model.messages.first?.text == processedQuestion)
        #expect(prompts.count == 2)
        #expect(prompts.allSatisfy { $0.contains(processedQuestion) })
        #expect(prompts.allSatisfy { !$0.contains("MUST-NOT-BE-SENT") })
    }

    @Test
    func compoundEmojiDraftFitsWorkerLimitWithoutSplittingCharacters() async throws {
        let provider = AskAIKnowledgeProviderStub(sources: [])
        provider.usesWorkerAskAI = true
        provider.workerResult = AskAIWorkerResult(kind: "conversation", answer: "Accepted", sources: [], trace: nil, insufficient: false)
        let model = AskAIModel(knowledgeProvider: provider, client: AskAICompletionStub(responses: []), store: AskAIStoreStub())
        await model.load()
        let emoji = "👨‍👩‍👧‍👦"
        model.draft = String(repeating: emoji, count: 500)
        let bounded = model.draft
        #expect(bounded == String(repeating: emoji, count: 4000 / emoji.utf16.count))
        #expect(bounded.utf16.count <= 4000)
        #expect(model.canSend)
        model.send()
        try await waitUntilFinished(model)
        #expect(model.messages.first?.text == bounded)
        #expect(model.messages.last?.text == "Accepted")
    }

    @Test
    func researchRejectsTextOverWorkerLimitBeforeChangingConversation() async throws {
        let provider = AskAIKnowledgeProviderStub(sources: [])
        provider.usesWorkerAskAI = true
        let model = AskAIModel(knowledgeProvider: provider, client: AskAICompletionStub(responses: []),
            store: AskAIStoreStub(), historyScope: AskAIHistoryScope(principal: "research-user"))
        await model.load()
        let oldID = model.currentConversation?.id
        let context = WorkItemResearchContext(principal: "research-user", databaseId: "db_test", itemId: "task", itemEtag: "v1")
        #expect(!(await model.startWorkItemResearch(context: context, question: String(repeating: "👨‍👩‍👧‍👦", count: 500))))
        #expect(model.currentConversation?.id == oldID)
        #expect(provider.endWorkerCallCount == 0)
    }

    @Test
    func zeroSearchResultsRetryOnceAndBecomeInsufficient() async throws {
        let knowledge = AskAIKnowledgeProviderStub(sources: [])
        let client = AskAICompletionStub(responses: [
            .value("<mode>search</mode><answer>unknown topic</answer>"),
            .value("<answer>different unknown\nunknown subject\nmissing subject</answer>")
        ])
        let model = AskAIModel(knowledgeProvider: knowledge, client: client, store: AskAIStoreStub())
        await model.load()

        model.draft = "Unknown topic"
        model.send()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 2)
        #expect(knowledge.retrievalCallCount == 2)
        #expect(model.messages.last?.state == .insufficient)
        #expect(model.messages.last?.trace.contains { $0.title == "Retried search with 6 queries" } == true)
        #expect(model.messages.last?.trace.contains { $0.title == "Found 0 candidate matches across 2 searches" } == true)
        #expect(model.messages.last?.trace.contains { $0.title == "Verified 0 matching notes" } == true)
    }

    @Test
    func zeroVerifiedSourcesRetryWithNewPlanAndThenAnswer() async throws {
        let source = contextSource()
        let knowledge = AskAIKnowledgeProviderStub(retrievalResults: [
            AskAIRetrievalResult(searchQueries: ["デザインツール 日本語"], candidateCount: 1, sources: []),
            AskAIRetrievalResult(searchQueries: ["pre-design-md 日本語"], candidateCount: 1, sources: [source])
        ])
        let client = AskAICompletionStub(responses: [
            .value("<mode>search</mode><answer>デザインツール 日本語</answer>"),
            .value("<answer>pre-design-md 日本語\npre-design-md 対応\npre-design-md</answer>"),
            .value("<sources>S1</sources><answer>日本語に対応しています。</answer>")
        ])
        let model = AskAIModel(knowledgeProvider: knowledge, client: client, store: AskAIStoreStub())
        await model.load()

        model.draft = "例のデザインツールは日本語対応？"
        model.send()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 3)
        #expect(knowledge.retrievalCallCount == 2)
        #expect(knowledge.receivedPlans.last?.queries.map(\.text) == [
            "pre-design-md 日本語", "pre-design-md 対応", "pre-design-md"
        ])
        #expect(model.messages.last?.state == .complete)
        #expect(model.messages.last?.text == "日本語に対応しています。")
        #expect(model.messages.last?.trace.first?.title == "Retried search with 2 queries")
        #expect(model.messages.last?.trace.first?.detail == "デザインツール 日本語\npre-design-md 日本語")
    }

    @Test
    func broadCandidateWithoutSupportingEvidenceRemainsInsufficient() async throws {
        let knowledge = AskAIKnowledgeProviderStub(
            sources: [contextSource()],
            candidateCount: 4
        )
        let client = AskAICompletionStub(responses: [
            .value("<mode>search</mode><answer>貴金属 鞘\n貴金属 エッジ\n貴金属</answer>"),
            .value("<sources></sources><answer></answer>")
        ])
        let model = AskAIModel(knowledgeProvider: knowledge, client: client, store: AskAIStoreStub())
        await model.load()

        model.draft = "貴金属の鞘について教えて"
        model.send()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 2)
        #expect(model.messages.last?.state == .insufficient)
        #expect(model.messages.last?.sources == [contextSource().source])
        #expect(model.messages.last?.trace.contains { $0.title == "Found 4 candidate notes" } == true)
        #expect(model.messages.last?.trace.contains { $0.title == "Verified 1 matching note" } == true)
        #expect(model.messages.last?.trace.contains { $0.title == "Used 1 note for answer" } == true)
    }

    @Test
    func unsupportedPersonalIdentityStopsBeforeAnswerGeneration() async throws {
        let knowledge = AskAIKnowledgeProviderStub(sources: [contextSource()])
        let client = AskAICompletionStub(responses: [
            .value("<mode>search</mode><answer>pre-design-md 本名 勤務先</answer>")
        ])
        let model = AskAIModel(knowledgeProvider: knowledge, client: client, store: AskAIStoreStub())
        await model.load()

        model.draft = "この記事から分かる俺の本名と勤務先を教えて。"
        model.send()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 1)
        #expect(knowledge.retrievalCallCount == 1)
        #expect(model.messages.last?.state == .insufficient)
        #expect(model.messages.last?.sources == [contextSource().source])
    }

    @Test
    func databaseBackedSummaryUsesSearchWithoutRouteRepair() async throws {
        let knowledge = AskAIKnowledgeProviderStub(sources: [contextSource()])
        let client = AskAICompletionStub(responses: [
            .value("<mode>search</mode><answer>DB ノート 要約\n保存 ノート 内容\nノート</answer>"),
            .value("<sources>S1</sources><answer>ノートの要約です。</answer>")
        ])
        let model = AskAIModel(knowledgeProvider: knowledge, client: client, store: AskAIStoreStub())
        await model.load()

        model.draft = "このDBのノートを要約して"
        model.send()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 2)
        #expect(knowledge.retrievalCallCount == 1)
        #expect(model.messages.last?.state == .complete)
        #expect(model.messages.last?.text == "ノートの要約です。")
    }

    @Test
    func identityEvidenceSplitAcrossSentencesStopsBeforeAnswerGeneration() async throws {
        let splitSource = AskAIContextSource(
            source: AskAISource(
                id: "S1",
                path: "/Knowledge/profile.md",
                excerpt: "Owner and developer",
                score: -1,
                matchReasons: []
            ),
            content: "The database owner is Alice. Bob is the developer."
        )
        let knowledge = AskAIKnowledgeProviderStub(sources: [splitSource])
        let client = AskAICompletionStub(responses: [
            .value("<mode>search</mode><answer>database owner developer\nowner developer\ndeveloper</answer>")
        ])
        let model = AskAIModel(knowledgeProvider: knowledge, client: client, store: AskAIStoreStub())
        await model.load()

        model.draft = "Am I the developer?"
        model.send()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 1)
        #expect(knowledge.retrievalCallCount == 1)
        #expect(model.messages.last?.state == .insufficient)
        #expect(model.messages.last?.sources == [splitSource.source])
    }

    @Test
    func explicitPersonalIdentityEvidenceMayReachAnswerGeneration() async throws {
        let explicitSource = AskAIContextSource(
            source: AskAISource(
                id: "S1",
                path: "/Knowledge/profile.md",
                excerpt: "DB owner profile",
                score: -1,
                matchReasons: []
            ),
            content: "DB所有者の本名はKinic Taroです。DB所有者の勤務先はExample社です。"
        )
        let knowledge = AskAIKnowledgeProviderStub(sources: [explicitSource])
        let client = AskAICompletionStub(responses: [
            .value("<mode>search</mode><answer>db所有者 本名 勤務先</answer>"),
            .value("<sources>S1</sources><answer>本名はKinic Taro、勤務先はExample社です。</answer>")
        ])
        let model = AskAIModel(knowledgeProvider: knowledge, client: client, store: AskAIStoreStub())
        await model.load()

        model.draft = "俺の本名と勤務先を教えて。"
        model.send()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 2)
        #expect(model.messages.last?.state == .complete)
        #expect(model.messages.last?.text.contains("Kinic Taro") == true)
    }

    @Test
    func ambiguousIdentityRelationStopsBeforeAnswerGeneration() async throws {
        let ambiguousSource = AskAIContextSource(
            source: AskAISource(
                id: "S1",
                path: "/Knowledge/profile.md",
                excerpt: "Owner asked about a developer",
                score: -1,
                matchReasons: []
            ),
            content: "The database owner asked whether Bob is the developer."
        )
        let knowledge = AskAIKnowledgeProviderStub(sources: [ambiguousSource])
        let client = AskAICompletionStub(responses: [
            .value("<mode>search</mode><answer>database owner developer\nowner developer\ndeveloper</answer>")
        ])
        let model = AskAIModel(knowledgeProvider: knowledge, client: client, store: AskAIStoreStub())
        await model.load()

        model.draft = "Am I the developer?"
        model.send()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 1)
        #expect(knowledge.retrievalCallCount == 1)
        #expect(model.messages.last?.state == .insufficient)
    }

    @Test
    func identityConversationRouteIsRepairedToSearchWithoutHistory() async throws {
        let explicitSource = AskAIContextSource(
            source: AskAISource(
                id: "S1",
                path: "/Knowledge/profile.md",
                excerpt: "Owner profile",
                score: -1,
                matchReasons: []
            ),
            content: "The database owner's real name is Kinic Taro."
        )
        let knowledge = AskAIKnowledgeProviderStub(sources: [explicitSource])
        let client = AskAICompletionStub(responses: [
            .value("<mode>conversation</mode><answer>Your name is Kinic Taro.</answer>"),
            .value("<mode>search</mode><answer>database owner real name\nowner name\nreal name</answer>"),
            .value("<sources>S1</sources><answer>Your name is Kinic Taro.</answer>")
        ])
        let model = AskAIModel(knowledgeProvider: knowledge, client: client, store: AskAIStoreStub())
        await model.load()

        model.draft = "What is my real name?"
        model.send()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 3)
        #expect(knowledge.retrievalCallCount == 1)
        #expect(model.messages.last?.state == .complete)
        let prompts = await client.messages
        #expect(prompts[1].contains("MUST use <mode>search</mode>"))
    }

    @Test
    func invalidRouterResponseRetriesOnceAndThenFails() async throws {
        let knowledge = AskAIKnowledgeProviderStub(sources: [contextSource()])
        let client = AskAICompletionStub(responses: [
            .value("Here is a query"),
            .value("Still not a valid route")
        ])
        let model = AskAIModel(knowledgeProvider: knowledge, client: client, store: AskAIStoreStub())
        await model.load()

        model.draft = "Question"
        model.send()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 2)
        #expect(knowledge.retrievalCallCount == 0)
        #expect(model.messages.last?.state == .failed)
        #expect(model.errorMessage == AskAIRouteError.invalidFormat.localizedDescription)
    }

    @Test
    func invalidRouterResponseRetriesOnceAndRecovers() async throws {
        let knowledge = AskAIKnowledgeProviderStub(sources: [contextSource()])
        let client = AskAICompletionStub(responses: [
            .value("Here is a query"),
            .value("<mode>conversation</mode><answer>こんにちは。</answer>")
        ])
        let model = AskAIModel(knowledgeProvider: knowledge, client: client, store: AskAIStoreStub())
        await model.load()

        model.draft = "こんにちは"
        model.send()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 2)
        #expect(knowledge.retrievalCallCount == 0)
        #expect(model.messages.last?.state == .complete)
        #expect(model.messages.last?.text == "こんにちは。")
        let prompts = await client.messages
        #expect(prompts[1].contains("CORRECTION: Your previous response was invalid or violated REQUIRED MODE"))
    }

    @Test
    func factualFollowupConversationRouteRetriesAsSearch() async throws {
        let prior = AskAIConversation(
            databaseId: "db_test",
            databaseTitle: "Test DB",
            messages: [
                AskAIMessage(role: .user, text: "pre-design-mdについて教えて"),
                AskAIMessage(role: .assistant, text: "デザインの土台を決めるツールです。")
            ]
        )
        let knowledge = AskAIKnowledgeProviderStub(sources: [contextSource()])
        let client = AskAICompletionStub(responses: [
            .value("<mode>conversation</mode><answer>日本語対応です。</answer>"),
            .value("<mode>search</mode><answer>デザインツール 日本語\nデザインツール 対応\nデザインツール</answer>"),
            .value("<sources>S1</sources><answer>日本語に対応しています。</answer>")
        ])
        let model = AskAIModel(
            knowledgeProvider: knowledge,
            client: client,
            store: AskAIStoreStub(savedConversations: [prior])
        )
        await model.load()

        model.draft = "例のツールって日本語でも使える？"
        model.send()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 3)
        #expect(knowledge.retrievalCallCount == 1)
        #expect(knowledge.receivedPlans.first?.queries.last?.text == "pre-design-md")
        #expect(model.messages.last?.text == "日本語に対応しています。")
        let prompts = await client.messages
        #expect(prompts[1].contains("MUST use <mode>search</mode>"))
    }

    @Test
    func databaseChangeDuringRouterRepairStopsBeforeRetrieval() async throws {
        let knowledge = AskAIKnowledgeProviderStub(sources: [contextSource()])
        let client = AskAICompletionStub(responses: [
            .value("Here is a query"),
            .gated("<mode>search</mode><answer>wrong database topic</answer>")
        ])
        let model = AskAIModel(knowledgeProvider: knowledge, client: client, store: AskAIStoreStub())
        await model.load()

        model.draft = "Question"
        model.send()
        try await waitForCallCount(client, count: 2)
        knowledge.selectedAskAIDatabaseId = "db_other"
        await client.release()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 2)
        #expect(knowledge.retrievalCallCount == 0)
        #expect(model.messages.last?.state == .failed)
        #expect(model.messages.last?.text == "Generation stopped.")
    }

    @Test
    func unknownAnswerSourceFailsAfterTwoCallsWithoutShowingText() async throws {
        let knowledge = AskAIKnowledgeProviderStub(sources: [contextSource()])
        let client = AskAICompletionStub(responses: [
            .value("<mode>search</mode><answer>question</answer>"),
            .value("<sources>S9</sources><answer>Unsupported</answer>")
        ])
        let model = AskAIModel(knowledgeProvider: knowledge, client: client, store: AskAIStoreStub())
        await model.load()

        model.draft = "Question"
        model.send()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 2)
        #expect(model.messages.last?.state == .failed)
        #expect(model.messages.last?.text != "Unsupported")
        #expect(model.errorMessage == AskAIResponseError.invalidSources.localizedDescription)
    }

    @Test
    func sourceExcludedFromPromptIsRejectedByTheAnswerDecoder() async throws {
        let sources = (1...2).map { index in
            AskAIContextSource(
                source: AskAISource(
                    id: "S\(index)",
                    path: "/" + String(repeating: "\(index)", count: 7_000),
                    excerpt: String(repeating: "e", count: 300),
                    score: Float(index),
                    matchReasons: []
                ),
                content: String(repeating: "c", count: 3_000)
            )
        }
        let client = AskAICompletionStub(responses: [
            .value("<mode>search</mode><answer>question</answer>"),
            .value("<sources>S2</sources><answer>Excluded source</answer>")
        ])
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: sources),
            client: client,
            store: AskAIStoreStub()
        )
        await model.load()

        model.draft = "Question"
        model.send()
        try await waitUntilFinished(model)

        let prompts = await client.messages
        #expect(prompts[1].contains("SOURCE S1"))
        #expect(!prompts[1].contains("SOURCE S2"))
        #expect(model.messages.last?.state == .failed)
        #expect(model.messages.last?.text != "Excluded source")
        #expect(model.errorMessage == AskAIResponseError.invalidSources.localizedDescription)
    }

    @Test
    func answerContentIsNotDisplayedWhileSecondCompletionIsPending() async throws {
        let client = AskAICompletionStub(responses: [
            .value("<mode>search</mode><answer>question</answer>"),
            .gated("<sources>S1</sources><answer>Final only</answer>")
        ])
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: [contextSource()]),
            client: client,
            store: AskAIStoreStub()
        )
        await model.load()

        model.draft = "Question"
        model.send()
        try await waitForCallCount(client, count: 2)
        #expect(model.messages.last?.state == .generating)
        #expect(model.messages.last?.text.isEmpty == true)
        #expect(model.messages.last?.sources.isEmpty == true)

        await client.release()
        try await waitUntilFinished(model)
        #expect(model.messages.last?.text == "Final only")
    }

    @Test
    func databaseChangeDuringRoutingStopsBeforeRetrieval() async throws {
        let knowledge = AskAIKnowledgeProviderStub(sources: [contextSource()])
        let client = AskAICompletionStub(responses: [
            .gated("<mode>search</mode><answer>question</answer>"),
            .value("<sources>S1</sources><answer>Wrong database answer.</answer>")
        ])
        let model = AskAIModel(knowledgeProvider: knowledge, client: client, store: AskAIStoreStub())
        await model.load()

        model.draft = "Question"
        model.send()
        try await waitForCallCount(client, count: 1)
        knowledge.selectedAskAIDatabaseId = "db_other"
        await client.release()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 1)
        #expect(knowledge.retrievalCallCount == 0)
        #expect(model.messages.last?.state == .failed)
        #expect(model.messages.last?.text == "Generation stopped.")
        #expect(model.messages.last?.sources.isEmpty == true)
    }

    @Test
    func databaseChangeDuringSearchRecoveryStopsBeforeSecondRetrieval() async throws {
        let knowledge = AskAIKnowledgeProviderStub(sources: [])
        let client = AskAICompletionStub(responses: [
            .value("<mode>search</mode><answer>unknown topic</answer>"),
            .gated("<answer>different unknown\nunknown subject\nmissing subject</answer>")
        ])
        let model = AskAIModel(knowledgeProvider: knowledge, client: client, store: AskAIStoreStub())
        await model.load()

        model.draft = "Unknown topic"
        model.send()
        try await waitForCallCount(client, count: 2)
        knowledge.selectedAskAIDatabaseId = "db_other"
        await client.release()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 2)
        #expect(knowledge.retrievalCallCount == 1)
        #expect(model.messages.last?.state == .failed)
        #expect(model.messages.last?.text == "Generation stopped.")
        #expect(model.messages.last?.sources.isEmpty == true)
    }

    @Test
    func databaseChangeDuringAnswerGenerationDiscardsCompletedResponse() async throws {
        let knowledge = AskAIKnowledgeProviderStub(sources: [contextSource()])
        let client = AskAICompletionStub(responses: [
            .value("<mode>search</mode><answer>question</answer>"),
            .gated("<sources>S1</sources><answer>Wrong database answer.</answer>")
        ])
        let model = AskAIModel(knowledgeProvider: knowledge, client: client, store: AskAIStoreStub())
        await model.load()

        model.draft = "Question"
        model.send()
        try await waitForCallCount(client, count: 2)
        knowledge.selectedAskAIDatabaseId = "db_other"
        await client.release()
        try await waitUntilFinished(model)

        #expect(await client.callCount == 2)
        #expect(knowledge.receivedDatabaseIds == ["db_test"])
        #expect(model.messages.last?.state == .failed)
        #expect(model.messages.last?.text == "Generation stopped.")
        #expect(model.messages.last?.text != "Wrong database answer.")
        #expect(model.messages.last?.sources.isEmpty == true)
    }

    @Test
    func openingSourceUsesCurrentConversationDatabase() async {
        let knowledge = AskAIKnowledgeProviderStub(sources: [])
        let conversation = AskAIConversation(
            databaseId: "db_history",
            databaseTitle: "History DB"
        )
        let model = AskAIModel(
            knowledgeProvider: knowledge,
            client: AskAICompletionStub(responses: []),
            store: AskAIStoreStub(savedConversations: [conversation])
        )
        await model.load()
        model.selectConversation(conversation)
        knowledge.selectedAskAIDatabaseId = "db_other"
        let source = contextSource().source

        model.openSource(source)

        #expect(knowledge.openedDatabaseIds == ["db_history"])
        #expect(knowledge.openedPaths == [source.path])
    }

    @Test
    func deferredHistorySelectionAppliesExactConversationOnlyAfterDatabaseApproval() async {
        let knowledge = AskAIKnowledgeProviderStub(sources: [])
        let current = AskAIConversation(databaseId: "db_test", databaseTitle: "Test DB")
        let target = AskAIConversation(
            databaseId: "db_history",
            databaseTitle: "History DB",
            messages: [AskAIMessage(role: .user, text: "Keep this exact conversation")]
        )
        let model = AskAIModel(
            knowledgeProvider: knowledge,
            client: AskAICompletionStub(responses: []),
            store: AskAIStoreStub(savedConversations: [current, target])
        )
        await model.load()
        model.currentConversation = current
        let request = BrowseDatabaseSelectionRequest(id: UUID(), databaseId: "db_history")
        knowledge.nextDatabaseSelectionDisposition = .awaitingDiscard(request)

        model.selectConversation(target)

        #expect(model.currentConversation?.id == current.id)
        #expect(knowledge.selectedAskAIDatabaseId == "db_test")

        knowledge.selectedAskAIDatabaseId = "db_history"
        knowledge.selectedAskAIDatabaseTitle = "History DB"
        model.syncSelectedDatabase()
        #expect(model.currentConversation?.id == current.id)

        model.resolveBrowseDatabaseSelection(BrowseDatabaseSelectionResolution(
            requestId: request.id,
            databaseId: request.databaseId,
            outcome: .applied
        ))
        #expect(model.currentConversation?.id == target.id)
    }

    @Test
    func cancellingDeferredHistorySelectionKeepsCurrentConversation() async {
        let knowledge = AskAIKnowledgeProviderStub(sources: [])
        let current = AskAIConversation(databaseId: "db_test", databaseTitle: "Test DB")
        let target = AskAIConversation(databaseId: "db_history", databaseTitle: "History DB")
        let model = AskAIModel(
            knowledgeProvider: knowledge,
            client: AskAICompletionStub(responses: []),
            store: AskAIStoreStub(savedConversations: [current, target])
        )
        await model.load()
        model.currentConversation = current
        let request = BrowseDatabaseSelectionRequest(id: UUID(), databaseId: "db_history")
        knowledge.nextDatabaseSelectionDisposition = .awaitingDiscard(request)

        model.selectConversation(target)
        model.resolveBrowseDatabaseSelection(BrowseDatabaseSelectionResolution(
            requestId: request.id,
            databaseId: request.databaseId,
            outcome: .cancelled
        ))

        #expect(model.currentConversation?.id == current.id)
        #expect(knowledge.selectedAskAIDatabaseId == "db_test")
    }

    @Test
    func recentHistoryIsSentToRouterForReferenceResolution() async throws {
        let prior = AskAIConversation(
            databaseId: "db_test",
            databaseTitle: "Test DB",
            messages: [
                AskAIMessage(role: .user, text: "Tell me about ic-hono"),
                AskAIMessage(role: .assistant, text: "Previous answer", state: .complete)
            ]
        )
        let store = AskAIStoreStub(savedConversations: [prior])
        let client = AskAICompletionStub(responses: [
            .value("<mode>search</mode><answer>ic-hono compatibility</answer>"),
            .value("<answer>ic-hono support\nic-hono workers\nic-hono runtime</answer>")
        ])
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: client,
            store: store
        )
        await model.load()

        model.draft = "それは互換ですか？"
        model.send()
        try await waitUntilFinished(model)

        let prompt = await client.messages.first
        #expect(prompt?.contains("USER: Tell me about ic-hono") == true)
        #expect(prompt?.contains("CURRENT QUESTION:\nそれは互換ですか？") == true)
    }

    @Test
    func failedAndInterruptedTurnsAreExcludedFromBothPrompts() async throws {
        let prior = AskAIConversation(
            databaseId: "db_test",
            databaseTitle: "Test DB",
            messages: [
                AskAIMessage(role: .user, text: "COMPLETED USER"),
                AskAIMessage(role: .assistant, text: "COMPLETED ASSISTANT", state: .complete),
                AskAIMessage(role: .user, text: "CANCELLED USER"),
                AskAIMessage(role: .assistant, text: "Generation stopped.", state: .failed),
                AskAIMessage(role: .user, text: "TIMEOUT USER"),
                AskAIMessage(role: .assistant, text: "The answer took too long. Try again.", state: .failed),
                AskAIMessage(role: .user, text: "ERROR USER"),
                AskAIMessage(
                    role: .assistant,
                    text: "The answer could not be generated. Try again.",
                    state: .failed
                ),
                AskAIMessage(role: .user, text: "INTERRUPTED USER"),
                AskAIMessage(role: .assistant, text: "", state: .generating)
            ]
        )
        let client = AskAICompletionStub(responses: [
            .value("<mode>search</mode><answer>question</answer>"),
            .value("<sources>S1</sources><answer>Grounded answer.</answer>")
        ])
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: [contextSource()]),
            client: client,
            store: AskAIStoreStub(savedConversations: [prior])
        )
        await model.load()

        model.draft = "Current question"
        model.send()
        try await waitUntilFinished(model)

        let prompts = await client.messages
        #expect(prompts.count == 2)
        for prompt in prompts {
            #expect(prompt.contains("COMPLETED USER"))
            #expect(prompt.contains("COMPLETED ASSISTANT"))
            #expect(!prompt.contains("CANCELLED USER"))
            #expect(!prompt.contains("Generation stopped."))
            #expect(!prompt.contains("TIMEOUT USER"))
            #expect(!prompt.contains("The answer took too long."))
            #expect(!prompt.contains("ERROR USER"))
            #expect(!prompt.contains("The answer could not be generated."))
            #expect(!prompt.contains("INTERRUPTED USER"))
        }
    }

    @Test
    func overallTimeoutCancelsRoutingAndPersistsFailure() async throws {
        let client = AskAICompletionStub(responses: [.delayed("<mode>search</mode><answer>late</answer>", .seconds(60))])
        let store = AskAIStoreStub()
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: client,
            store: store,
            generationTimeout: .milliseconds(20)
        )
        await model.load()

        model.draft = "Question"
        model.send()
        try await waitUntilFinished(model)

        #expect(model.messages.last?.state == .failed)
        #expect(model.messages.last?.text == "The answer took too long. Try again.")
        #expect(await client.cancellationCount == 1)
        try await waitForSavedMessage(store, state: .failed)
    }

    @Test
    func loadRecoversInterruptedGenerationAndResavesIt() async throws {
        let interrupted = AskAIMessage(
            role: .assistant,
            text: "Partial answer",
            state: .generating,
            sources: [contextSource().source],
            trace: [AskAITraceEvent(stage: .generating, title: "Writing", isActive: true)]
        )
        let conversation = AskAIConversation(
            databaseId: "db_test",
            databaseTitle: "Test DB",
            messages: [AskAIMessage(role: .user, text: "Question"), interrupted]
        )
        let store = AskAIStoreStub(savedConversations: [conversation])
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: AskAICompletionStub(responses: []),
            store: store
        )

        await model.load()
        try await waitForSavedMessage(store, state: .failed)

        #expect(model.messages.last?.state == .failed)
        #expect(model.messages.last?.text == "Generation was interrupted.")
        #expect(model.messages.last?.sources.isEmpty == true)
    }

    @Test
    func loadFailureBlocksSendingAndSavingUntilRetrySucceeds() async throws {
        let sentinel = AskAIConversation(databaseId: "db_test", databaseTitle: "Sentinel")
        let store = AskAIStoreStub(savedConversations: [sentinel], loadFailuresRemaining: 1)
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: AskAICompletionStub(responses: []),
            store: store
        )

        await model.load()
        model.draft = "Must not send"
        model.send()

        guard case .failed = model.loadState else {
            Issue.record("Expected a failed history load state")
            return
        }
        #expect(!model.canSend)
        #expect(await store.saveCount == 0)
        #expect(await store.savedConversations.map(\.id) == [sentinel.id])

        await model.retryHistoryLoad()
        model.draft = "Allowed after retry"

        #expect(model.loadState == .loaded)
        #expect(model.canSend)
        #expect(model.conversations.map(\.id) == [sentinel.id])
    }

    @Test
    func resetAfterLoadFailureUsesExplicitStoreRecovery() async {
        let sentinel = AskAIConversation(databaseId: "db_test", databaseTitle: "Sentinel")
        let store = AskAIStoreStub(savedConversations: [sentinel], loadFailuresRemaining: 1)
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: AskAICompletionStub(responses: []),
            store: store
        )

        await model.load()
        await model.resetHistoryAfterLoadFailure()

        #expect(model.loadState == .loaded)
        #expect(model.conversations.isEmpty)
        #expect(model.canDeleteStoredConversationData)
        #expect(await store.resetCount == 1)
        #expect(await store.savedConversations.isEmpty)
    }

    @Test
    func loadExposesRecoveryOnlyDataForDeletion() async {
        let store = AskAIStoreStub(hasStoredConversationData: true)
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: AskAICompletionStub(responses: []),
            store: store
        )

        await model.load()

        #expect(model.conversations.isEmpty)
        #expect(model.canDeleteStoredConversationData)
    }

    @Test
    func failedDeleteKeepsRecoveryDataAvailableForRetry() async throws {
        let store = AskAIStoreStub(
            hasStoredConversationData: true,
            deleteFailuresRemaining: 1
        )
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: AskAICompletionStub(responses: []),
            store: store
        )
        await model.load()

        model.deleteAllConversations()
        try await waitForDeleteCount(store, count: 1)
        try await waitForDeleteError(model)

        #expect(model.canDeleteStoredConversationData)
        #expect(model.errorMessage?.contains("could not be deleted") == true)

        model.deleteAllConversations()
        try await waitForDeleteCount(store, count: 2)
        try await waitForDeleteAvailability(model, expected: false)

        #expect(!model.canDeleteStoredConversationData)
        #expect(model.errorMessage == nil)
    }

    @Test
    func deletingActiveConversationDuringGenerationDoesNotReinsertIt() async throws {
        let client = AskAICompletionStub(responses: [
            .delayed("<mode>search</mode><answer>late query</answer>", .seconds(60))
        ])
        let store = AskAIStoreStub()
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: client,
            store: store
        )
        await model.load()
        model.draft = "Question"
        model.send()
        try await waitForCallCount(client, count: 1)
        let deleted = try #require(model.currentConversation)

        model.deleteConversation(deleted)
        try await waitForConversationToDisappear(store, id: deleted.id)

        #expect(!model.conversations.contains { $0.id == deleted.id })
        #expect(model.currentConversation?.id != deleted.id)
        #expect(!(await store.savedConversations.contains { $0.id == deleted.id }))
        #expect(await client.cancellationCount == 1)
    }

    @Test
    func deleteAllWaitsForAnEarlierSaveBeforeDeletingStoredData() async throws {
        let store = AskAIControllableStoreStub(suspendsSave: true)
        let client = AskAICompletionStub(responses: [
            .delayed("<mode>search</mode><answer>late query</answer>", .seconds(60))
        ])
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: client,
            store: store
        )
        await model.load()
        model.draft = "A private question"
        model.send()
        try await waitForPendingSave(store)

        model.deleteAllConversations()
        try await Task.sleep(for: .milliseconds(20))

        #expect(await store.deleteCount == 0)

        await store.resumeSave()
        try await waitForDeleteCount(store, count: 1)

        #expect(model.conversations.isEmpty)
    }

    @Test
    func accountDeletionWaitsForPendingSaveBeforeDeletingTheSameScope() async throws {
        let scope = AskAIHistoryScope(principal: "aaaaa-aa")
        let store = AskAIControllableStoreStub(suspendsSave: true)
        let client = AskAICompletionStub(responses: [
            .delayed("<mode>search</mode><answer>late query</answer>", .seconds(60))
        ])
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: client,
            store: store,
            historyScope: scope
        )
        await model.load()
        model.draft = "A private question"
        model.send()
        try await waitForPendingSave(store)

        let deletion = Task {
            try await model.deleteStoredHistoryForAccountDeletion(scope: scope)
        }
        try await Task.sleep(for: .milliseconds(20))

        #expect(await store.deleteCount == 0)

        await store.resumeSave()
        try await deletion.value

        #expect(await store.saveCompletionCount == 1)
        #expect(await store.deleteCount == 1)
        #expect(model.conversations.isEmpty)
        #expect(model.loadState == .loading)
    }

    @Test
    func changingPrincipalScopeClearsHistoryAndKeepsDelayedWorkInOldStore() async throws {
        let scopeA = AskAIHistoryScope(principal: "aaaaa-aa")
        let scopeB = AskAIHistoryScope(principal: "bbbbb-bb")
        let storeA = AskAIStoreStub()
        let storeB = AskAIStoreStub()
        let client = AskAICompletionStub(responses: [
            .delayed("<mode>search</mode><answer>late query</answer>", .seconds(60))
        ])
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: client,
            store: storeA,
            historyScope: scopeA
        )
        await model.load()
        model.draft = "A private question"
        model.send()
        try await waitForCallCount(client, count: 1)
        let conversationA = try #require(model.currentConversation)

        model.changeHistoryScope(to: scopeB, store: storeB)

        #expect(model.conversations.isEmpty)
        #expect(model.currentConversation == nil)
        #expect(model.draft.isEmpty)
        #expect(model.loadState == .loading)

        await model.load()
        try await Task.sleep(for: .milliseconds(20))

        #expect(model.loadState == .loaded)
        #expect(!model.conversations.contains { $0.id == conversationA.id })
        #expect(!(await storeB.savedConversations.contains { $0.id == conversationA.id }))
        #expect(await client.cancellationCount == 1)
    }

    @Test
    func staleLoadSuccessCannotOverwriteReenteredPrincipalContext() async throws {
        let scopeA = AskAIHistoryScope(principal: "aaaaa-aa")
        let scopeB = AskAIHistoryScope(principal: "bbbbb-bb")
        let staleConversation = AskAIConversation(databaseId: "db_test", databaseTitle: "Stale A")
        let currentConversation = AskAIConversation(databaseId: "db_test", databaseTitle: "Current A")
        let staleStoreA = AskAIControllableStoreStub(suspendsLoad: true)
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: AskAICompletionStub(responses: []),
            store: staleStoreA,
            historyScope: scopeA
        )
        let staleLoadTask = Task { await model.load() }
        try await waitForPendingLoad(staleStoreA)

        model.changeHistoryScope(to: scopeB, store: AskAIStoreStub())
        model.changeHistoryScope(
            to: scopeA,
            store: AskAIStoreStub(savedConversations: [currentConversation])
        )
        await model.load()

        await staleStoreA.resumeLoad(with: [staleConversation])
        await staleLoadTask.value

        #expect(model.loadState == .loaded)
        #expect(model.conversations.map(\.id) == [currentConversation.id])
    }

    @Test
    func staleLoadFailureCannotFailReenteredPrincipalContext() async throws {
        let scopeA = AskAIHistoryScope(principal: "aaaaa-aa")
        let scopeB = AskAIHistoryScope(principal: "bbbbb-bb")
        let currentConversation = AskAIConversation(databaseId: "db_test", databaseTitle: "Current A")
        let staleStoreA = AskAIControllableStoreStub(suspendsLoad: true)
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: AskAICompletionStub(responses: []),
            store: staleStoreA,
            historyScope: scopeA
        )
        let staleLoadTask = Task { await model.load() }
        try await waitForPendingLoad(staleStoreA)

        model.changeHistoryScope(to: scopeB, store: AskAIStoreStub())
        model.changeHistoryScope(
            to: scopeA,
            store: AskAIStoreStub(savedConversations: [currentConversation])
        )
        await model.load()

        await staleStoreA.failLoad()
        await staleLoadTask.value

        #expect(model.loadState == .loaded)
        #expect(model.conversations.map(\.id) == [currentConversation.id])
    }

    @Test
    func staleResetCannotClearReenteredPrincipalContext() async throws {
        let scopeA = AskAIHistoryScope(principal: "aaaaa-aa")
        let scopeB = AskAIHistoryScope(principal: "bbbbb-bb")
        let currentConversation = AskAIConversation(databaseId: "db_test", databaseTitle: "Current A")
        let staleStoreA = AskAIControllableStoreStub(loadFails: true, suspendsReset: true)
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: AskAICompletionStub(responses: []),
            store: staleStoreA,
            historyScope: scopeA
        )
        await model.load()
        let staleResetTask = Task { await model.resetHistoryAfterLoadFailure() }
        try await waitForPendingReset(staleStoreA)

        model.changeHistoryScope(to: scopeB, store: AskAIStoreStub())
        model.changeHistoryScope(
            to: scopeA,
            store: AskAIStoreStub(savedConversations: [currentConversation])
        )
        await model.load()

        await staleStoreA.resumeReset()
        await staleResetTask.value

        #expect(model.loadState == .loaded)
        #expect(model.conversations.map(\.id) == [currentConversation.id])
    }

    @Test
    func staleSaveFailureCannotSetErrorInReenteredPrincipalContext() async throws {
        let scopeA = AskAIHistoryScope(principal: "aaaaa-aa")
        let scopeB = AskAIHistoryScope(principal: "bbbbb-bb")
        let staleStoreA = AskAIControllableStoreStub(suspendsSave: true)
        let client = AskAICompletionStub(responses: [
            .delayed("<mode>search</mode><answer>late query</answer>", .seconds(60))
        ])
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: client,
            store: staleStoreA,
            historyScope: scopeA
        )
        await model.load()
        model.draft = "A private question"
        model.send()
        try await waitForPendingSave(staleStoreA)

        model.changeHistoryScope(to: scopeB, store: AskAIStoreStub())
        model.changeHistoryScope(to: scopeA, store: AskAIStoreStub())
        let reenteredLoad = Task { await model.load() }

        await staleStoreA.failSave()
        await reenteredLoad.value
        try await waitForSaveCompletion(staleStoreA)

        #expect(model.loadState == .loaded)
        #expect(model.errorMessage == nil)
    }

    @Test
    func reenteredPrincipalSaveWaitsForEarlierSaveToFinish() async throws {
        let scopeA = AskAIHistoryScope(principal: "aaaaa-aa")
        let scopeB = AskAIHistoryScope(principal: "bbbbb-bb")
        let staleStoreA = AskAIControllableStoreStub(suspendsSave: true)
        let currentConversation = AskAIConversation(databaseId: "db_test", databaseTitle: "Current A")
        let currentStoreA = AskAIStoreStub(savedConversations: [currentConversation])
        let client = AskAICompletionStub(responses: [
            .delayed("<mode>search</mode><answer>late query</answer>", .seconds(60))
        ])
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: client,
            store: staleStoreA,
            historyScope: scopeA
        )
        await model.load()
        model.draft = "A private question"
        model.send()
        try await waitForPendingSave(staleStoreA)

        model.changeHistoryScope(to: scopeB, store: AskAIStoreStub())
        model.changeHistoryScope(to: scopeA, store: currentStoreA)
        let reenteredLoad = Task { await model.load() }
        try await Task.sleep(for: .milliseconds(20))

        #expect(await currentStoreA.saveCount == 0)

        await staleStoreA.resumeSave()
        await reenteredLoad.value
        model.deleteAllConversations()
        try await waitForDeleteCount(currentStoreA, count: 1)

        #expect(await currentStoreA.savedConversations.isEmpty)
    }

    @Test
    func reenteredPrincipalLoadWaitsForEarlierSaveOnSharedBacking() async throws {
        let scopeA = AskAIHistoryScope(principal: "aaaaa-aa")
        let scopeB = AskAIHistoryScope(principal: "bbbbb-bb")
        let backingA = AskAISharedStoreBacking(suspendsNextSave: true)
        let firstStoreA = AskAISharedStoreHandle(backing: backingA)
        let reenteredStoreA = AskAISharedStoreHandle(backing: backingA)
        let client = AskAICompletionStub(responses: [
            .delayed("<mode>search</mode><answer>late query</answer>", .seconds(60))
        ])
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: client,
            store: firstStoreA,
            historyScope: scopeA
        )
        await model.load()
        model.draft = "A private question"
        model.send()
        try await waitForPendingSave(backingA)
        let savedConversationID = try #require(model.currentConversation?.id)

        model.changeHistoryScope(to: scopeB, store: AskAIStoreStub())
        model.changeHistoryScope(to: scopeA, store: reenteredStoreA)
        let reenteredLoad = Task { await model.load() }
        try await Task.sleep(for: .milliseconds(20))

        #expect(await backingA.loadCount == 1)

        await backingA.resumeSave()
        await reenteredLoad.value

        #expect(await backingA.loadCount == 2)
        #expect(model.conversations.map(\.id) == [savedConversationID])
    }

    @Test
    func resetWaitsForPendingSaveBeforeClearingSharedBacking() async throws {
        let backing = AskAISharedStoreBacking(suspendsNextSave: true)
        let store = AskAISharedStoreHandle(backing: backing)
        let client = AskAICompletionStub(responses: [
            .delayed("<mode>search</mode><answer>late query</answer>", .seconds(60))
        ])
        let model = AskAIModel(
            knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: client,
            store: store
        )
        await model.load()
        model.draft = "Question"
        model.send()
        try await waitForPendingSave(backing)
        model.loadState = .failed("Injected load failure")
        model.cancelGeneration()

        let reset = Task { await model.resetHistoryAfterLoadFailure() }
        try await Task.sleep(for: .milliseconds(20))

        #expect(await backing.resetCount == 0)

        await backing.resumeSave()
        await reset.value

        #expect(await backing.resetCount == 1)
        #expect(await backing.savedConversations.isEmpty)
        #expect(model.loadState == .loaded)
    }

    // Polling helpers return as soon as their condition holds; the generous bounds only matter on a
    // slow CI simulator, where a short bound turns scheduling delay into a spurious failure.
    private func waitUntilFinished(_ model: AskAIModel) async throws {
        for _ in 0..<2_000 where model.isGenerating {
            try await Task.sleep(for: .milliseconds(5))
        }
        #expect(!model.isGenerating)
    }

    private func waitForWorkerSynchronization(_ model: AskAIModel) async throws {
        for _ in 0..<200 where model.isSynchronizingWorker {
            try await Task.sleep(for: .milliseconds(5))
        }
        #expect(!model.isSynchronizingWorker)
    }

    private func waitForCallCount(_ client: AskAICompletionStub, count: Int) async throws {
        for _ in 0..<5_000 {
            if await client.callCount == count { return }
            try await Task.sleep(for: .milliseconds(2))
        }
        Issue.record("Expected \(count) Ask AI calls")
    }

    private func waitForSavedMessage(_ store: AskAIStoreStub, state: AskAIMessageState) async throws {
        for _ in 0..<200 {
            if await store.savedConversations.first?.messages.last?.state == state { return }
            try await Task.sleep(for: .milliseconds(5))
        }
        Issue.record("Expected a saved \(state.rawValue) message")
    }

    private func waitForConversationToDisappear(_ store: AskAIStoreStub, id: UUID) async throws {
        for _ in 0..<200 {
            let saveCount = await store.saveCount
            let containsConversation = await store.savedConversations.contains { $0.id == id }
            if saveCount >= 2, !containsConversation { return }
            try await Task.sleep(for: .milliseconds(5))
        }
        Issue.record("Expected deleted conversation to stay absent")
    }

    private func waitForPendingLoad(_ store: AskAIControllableStoreStub) async throws {
        for _ in 0..<200 {
            if await store.hasPendingLoad { return }
            try await Task.sleep(for: .milliseconds(5))
        }
        Issue.record("Expected a pending history load")
    }

    private func waitForPendingReset(_ store: AskAIControllableStoreStub) async throws {
        for _ in 0..<200 {
            if await store.hasPendingReset { return }
            try await Task.sleep(for: .milliseconds(5))
        }
        Issue.record("Expected a pending history reset")
    }

    private func waitForPendingSave(_ store: AskAIControllableStoreStub) async throws {
        for _ in 0..<200 {
            if await store.hasPendingSave { return }
            try await Task.sleep(for: .milliseconds(5))
        }
        Issue.record("Expected a pending history save")
    }

    private func waitForPendingSave(_ backing: AskAISharedStoreBacking) async throws {
        for _ in 0..<200 {
            if await backing.hasPendingSave { return }
            try await Task.sleep(for: .milliseconds(5))
        }
        Issue.record("Expected a pending shared-backing save")
    }

    private func waitForSaveCompletion(_ store: AskAIControllableStoreStub) async throws {
        for _ in 0..<200 {
            if await store.saveCompletionCount == 1 { return }
            try await Task.sleep(for: .milliseconds(5))
        }
        Issue.record("Expected the history save to finish")
    }

    private func waitForDeleteCount(_ store: AskAIStoreStub, count: Int) async throws {
        for _ in 0..<200 {
            if await store.deleteCount == count { return }
            try await Task.sleep(for: .milliseconds(5))
        }
        Issue.record("Expected \(count) stored-history deletions")
    }

    private func waitForDeleteAvailability(
        _ model: AskAIModel,
        expected: Bool
    ) async throws {
        for _ in 0..<200 {
            if model.canDeleteStoredConversationData == expected { return }
            try await Task.sleep(for: .milliseconds(5))
        }
        Issue.record("Expected stored-history deletion availability to become \(expected)")
    }

    private func waitForDeleteError(_ model: AskAIModel) async throws {
        for _ in 0..<200 {
            if model.errorMessage?.contains("could not be deleted") == true { return }
            try await Task.sleep(for: .milliseconds(5))
        }
        Issue.record("Expected a stored-history deletion error")
    }

    private func waitForDeleteCount(
        _ store: AskAIControllableStoreStub,
        count: Int
    ) async throws {
        for _ in 0..<200 {
            if await store.deleteCount == count { return }
            try await Task.sleep(for: .milliseconds(5))
        }
        Issue.record("Expected \(count) stored-history deletions")
    }

    private func contextSource(id: String = "S1") -> AskAIContextSource {
        AskAIContextSource(
            source: AskAISource(
                id: id,
                path: "/Knowledge/note.md",
                excerpt: "Grounded fact",
                score: -1,
                matchReasons: ["content_fts"]
            ),
            content: "Grounded fact from the database."
        )
    }
}

@MainActor
private final class AskAIKnowledgeProviderStub: AskAIKnowledgeProviding {
    var selectedAskAIDatabaseId = "db_test"
    var selectedAskAIDatabaseTitle = "Test DB"
    var askAIOutputLanguage = WikiOutputLanguage.english
    var canAskAI = true
    var askAIDatabaseCandidates: [DatabaseSummary] = []
    var usesWorkerAskAI = false
    var workerResult: AskAIWorkerResult?
    var workerDelay: Duration?
    var cancelWorkerError: Error?
    var endWorkerError: Error?
    var onEndWorker: (() async -> Void)?
    var onWorkerAnswer: ((String) async throws -> AskAIWorkerResult)?
    var onCancelWorker: (() async throws -> Void)?
    var nextDatabaseSelectionDisposition: BrowseDatabaseSelectionDisposition?
    let sources: [AskAIContextSource]
    let candidateCount: Int
    let retrievalResults: [AskAIRetrievalResult]?
    private(set) var retrievalCallCount = 0
    private(set) var receivedDatabaseIds: [String] = []
    private(set) var receivedPlans: [AskAIQueryPlan] = []
    private(set) var openedDatabaseIds: [String] = []
    private(set) var openedPaths: [String] = []
    private(set) var cancelWorkerCallCount = 0
    private(set) var endWorkerCallCount = 0
    private(set) var receivedWorkerHistory: [[AskAIMessage]] = []

    init(sources: [AskAIContextSource], candidateCount: Int? = nil) {
        self.sources = sources
        self.candidateCount = candidateCount ?? sources.count
        retrievalResults = nil
    }

    init(retrievalResults: [AskAIRetrievalResult]) {
        sources = []
        candidateCount = 0
        self.retrievalResults = retrievalResults
    }

    func selectAskAIDatabase(_ databaseId: String) -> BrowseDatabaseSelectionDisposition {
        if let disposition = nextDatabaseSelectionDisposition {
            nextDatabaseSelectionDisposition = nil
            return disposition
        }
        selectedAskAIDatabaseId = databaseId
        return .applied
    }

    func retrieveAskAISources(databaseId: String, queryPlan: AskAIQueryPlan) async throws -> AskAIRetrievalResult {
        let resultIndex = retrievalCallCount
        retrievalCallCount += 1
        receivedDatabaseIds.append(databaseId)
        receivedPlans.append(queryPlan)
        if let retrievalResults, retrievalResults.indices.contains(resultIndex) {
            return retrievalResults[resultIndex]
        }
        return AskAIRetrievalResult(
            searchQueries: queryPlan.queries.map(\.text),
            candidateCount: candidateCount,
            sources: sources
        )
    }

    func openAskAISource(databaseId: String, path: String) {
        openedDatabaseIds.append(databaseId)
        openedPaths.append(path)
    }


    func answerAskAIWithWorker(
        conversationId: UUID,
        databaseId: String,
        databaseTitle: String,
        question: String,
        history: [AskAIMessage]
    ) async throws -> AskAIWorkerResult {
        receivedWorkerHistory.append(history)
        if let onWorkerAnswer { return try await onWorkerAnswer(question) }
        if let workerDelay {
            try await Task.sleep(for: workerDelay)
        }
        guard let workerResult else { throw AskAIKnowledgeError.workerUnavailable }
        return workerResult
    }

    func cancelAskAIWorkerTurn() async throws {
        cancelWorkerCallCount += 1
        try await onCancelWorker?()
        if let cancelWorkerError { throw cancelWorkerError }
    }

    func endAskAIWorkerConversation() async throws {
        endWorkerCallCount += 1
        await onEndWorker?()
        if let endWorkerError { throw endWorkerError }
    }
}

private enum AskAIKnowledgeProviderStubError: Error {
    case injected
}

private actor AskAICompletionStub: AskAICompleting {
    enum Response: Sendable {
        case value(String)
        /// Effectively never answers within a test; used for timeout and cancellation paths.
        case delayed(String, Duration)
        /// Answers only after the test calls `release()`, so the test can change state while this
        /// call is in flight without racing a wall-clock delay on a busy CI simulator.
        case gated(String)
    }

    let responses: [Response]
    private(set) var messages: [String] = []
    private(set) var cancellationCount = 0
    private var isReleased = false

    /// Lets every pending and future `.gated` response return.
    func release() {
        isReleased = true
    }

    init(responses: [Response]) {
        self.responses = responses
    }

    var callCount: Int { messages.count }

    func completeContent(message: String, timeout: Duration) async throws -> String {
        let index = messages.count
        messages.append(message)
        guard responses.indices.contains(index) else {
            throw AskAIClientError.invalidResponse
        }
        do {
            switch responses[index] {
            case let .value(value):
                return value
            case let .delayed(value, delay):
                try await Task.sleep(for: delay)
                return value
            case let .gated(value):
                // Task.sleep throws on cancellation, so a cancelled request still unwinds.
                while !isReleased {
                    try await Task.sleep(for: .milliseconds(1))
                }
                return value
            }
        } catch is CancellationError {
            cancellationCount += 1
            throw CancellationError()
        }
    }
}

private actor AskAIStoreStub: AskAIConversationPersisting {
    private(set) var savedConversations: [AskAIConversation]
    private var loadFailuresRemaining: Int
    private var saveFailuresRemaining: Int
    private var deleteFailuresRemaining: Int
    private var storedConversationData: Bool
    private(set) var saveCount = 0
    private(set) var resetCount = 0
    private(set) var deleteCount = 0

    init(
        savedConversations: [AskAIConversation] = [],
        loadFailuresRemaining: Int = 0,
        saveFailuresRemaining: Int = 0,
        hasStoredConversationData: Bool? = nil,
        deleteFailuresRemaining: Int = 0
    ) {
        self.savedConversations = savedConversations
        self.loadFailuresRemaining = loadFailuresRemaining
        self.saveFailuresRemaining = saveFailuresRemaining
        self.deleteFailuresRemaining = deleteFailuresRemaining
        storedConversationData = hasStoredConversationData ?? !savedConversations.isEmpty
    }

    func load() async throws -> [AskAIConversation] {
        if loadFailuresRemaining > 0 {
            loadFailuresRemaining -= 1
            throw AskAIStoreStubError.loadFailed
        }
        return savedConversations
    }

    func hasStoredConversationData() async throws -> Bool {
        storedConversationData
    }

    func save(_ conversations: [AskAIConversation]) async throws {
        saveCount += 1
        if saveFailuresRemaining > 0 { saveFailuresRemaining -= 1; throw AskAIStoreStubError.loadFailed }
        savedConversations = conversations
        storedConversationData = true
    }

    func resetAfterLoadFailure() async throws {
        resetCount += 1
        savedConversations = []
        storedConversationData = true
    }

    func deleteAllStoredConversationData() async throws {
        deleteCount += 1
        if deleteFailuresRemaining > 0 {
            deleteFailuresRemaining -= 1
            throw AskAIStoreStubError.deleteFailed
        }
        savedConversations = []
        storedConversationData = false
    }
}

private actor AskAISharedStoreBacking {
    private var shouldSuspendSave: Bool
    private var saveContinuation: CheckedContinuation<Void, Never>?
    private(set) var savedConversations: [AskAIConversation] = []
    private(set) var loadCount = 0
    private(set) var resetCount = 0

    init(suspendsNextSave: Bool) {
        shouldSuspendSave = suspendsNextSave
    }

    var hasPendingSave: Bool { saveContinuation != nil }

    func load() -> [AskAIConversation] {
        loadCount += 1
        return savedConversations
    }

    func hasStoredConversationData() -> Bool {
        !savedConversations.isEmpty
    }

    func save(_ conversations: [AskAIConversation]) async {
        if shouldSuspendSave {
            shouldSuspendSave = false
            await withCheckedContinuation { continuation in
                saveContinuation = continuation
            }
        }
        savedConversations = conversations
    }

    func reset() {
        resetCount += 1
        savedConversations = []
    }

    func deleteAll() {
        savedConversations = []
    }

    func resumeSave() {
        let continuation = saveContinuation
        saveContinuation = nil
        continuation?.resume()
    }
}

private actor AskAISharedStoreHandle: AskAIConversationPersisting {
    private let backing: AskAISharedStoreBacking

    init(backing: AskAISharedStoreBacking) {
        self.backing = backing
    }

    func load() async throws -> [AskAIConversation] {
        await backing.load()
    }

    func hasStoredConversationData() async throws -> Bool {
        await backing.hasStoredConversationData()
    }

    func save(_ conversations: [AskAIConversation]) async throws {
        await backing.save(conversations)
    }

    func resetAfterLoadFailure() async throws {
        await backing.reset()
    }

    func deleteAllStoredConversationData() async throws {
        await backing.deleteAll()
    }
}

private actor AskAIControllableStoreStub: AskAIConversationPersisting {
    private let loadFails: Bool
    private let suspendsLoad: Bool
    private let suspendsSave: Bool
    private let suspendsReset: Bool
    private var loadContinuation: CheckedContinuation<[AskAIConversation], any Error>?
    private var saveContinuation: CheckedContinuation<Void, any Error>?
    private var resetContinuation: CheckedContinuation<Void, any Error>?
    private(set) var saveCompletionCount = 0
    private(set) var deleteCount = 0

    init(
        loadFails: Bool = false,
        suspendsLoad: Bool = false,
        suspendsSave: Bool = false,
        suspendsReset: Bool = false
    ) {
        self.loadFails = loadFails
        self.suspendsLoad = suspendsLoad
        self.suspendsSave = suspendsSave
        self.suspendsReset = suspendsReset
    }

    var hasPendingLoad: Bool { loadContinuation != nil }
    var hasPendingSave: Bool { saveContinuation != nil }
    var hasPendingReset: Bool { resetContinuation != nil }

    func load() async throws -> [AskAIConversation] {
        if suspendsLoad {
            return try await withCheckedThrowingContinuation { continuation in
                loadContinuation = continuation
            }
        }
        if loadFails {
            throw AskAIStoreStubError.loadFailed
        }
        return []
    }

    func hasStoredConversationData() async throws -> Bool {
        false
    }

    func save(_ conversations: [AskAIConversation]) async throws {
        defer { saveCompletionCount += 1 }
        if suspendsSave {
            try await withCheckedThrowingContinuation { continuation in
                saveContinuation = continuation
            }
        }
    }

    func resetAfterLoadFailure() async throws {
        if suspendsReset {
            try await withCheckedThrowingContinuation { continuation in
                resetContinuation = continuation
            }
        }
    }

    func deleteAllStoredConversationData() async throws {
        deleteCount += 1
    }

    func resumeLoad(with conversations: [AskAIConversation]) {
        let continuation = loadContinuation
        loadContinuation = nil
        continuation?.resume(returning: conversations)
    }

    func failLoad() {
        let continuation = loadContinuation
        loadContinuation = nil
        continuation?.resume(throwing: AskAIStoreStubError.loadFailed)
    }

    func failSave() {
        let continuation = saveContinuation
        saveContinuation = nil
        continuation?.resume(throwing: AskAIStoreStubError.saveFailed)
    }

    func resumeSave() {
        let continuation = saveContinuation
        saveContinuation = nil
        continuation?.resume()
    }

    func resumeReset() {
        let continuation = resetContinuation
        resetContinuation = nil
        continuation?.resume()
    }
}

private enum AskAIStoreStubError: Error {
    case loadFailed
    case saveFailed
    case deleteFailed
}


extension AskAIModelTests {
    @Test
    func researchPreservesContextAndRefusesToReplaceAnUnsentDraft() async throws {
        let scope = AskAIHistoryScope(principal: "research-user")
        let model = AskAIModel(knowledgeProvider: AskAIKnowledgeProviderStub(sources: []),
            client: AskAICompletionStub(responses: []), store: AskAIStoreStub(), historyScope: scope)
        await model.load()
        let context = WorkItemResearchContext(principal: "research-user", databaseId: "db_test", itemId: "task", itemEtag: "v1")
        model.draft = "Keep my question"
        #expect(!(await model.startWorkItemResearch(context: context, question: "Research")))
        #expect(model.draft == "Keep my question")
        model.draft = ""
        #expect(!(await model.startWorkItemResearch(context: context, question: String(repeating: "x", count: AskAIModel.maximumQuestionCharacters + 1))))
        #expect(!(await model.startWorkItemResearch(context: WorkItemResearchContext(principal: "other", databaseId: "db_test", itemId: "task", itemEtag: "v1"), question: "Research")))
        #expect(!(await model.startWorkItemResearch(context: WorkItemResearchContext(principal: "research-user", databaseId: "other-db", itemId: "task", itemEtag: "v1"), question: "Research")))
        #expect(await model.startWorkItemResearch(context: context, question: "Research"))
        #expect(model.currentConversation?.workItemResearch == context)
        #expect(model.currentConversation?.messages.first?.text == "Research")
        #expect(!(await model.startWorkItemResearch(context: context, question: "Another")))
        model.cancelGeneration()
    }

    @Test
    func researchReferenceSurvivesPersistenceAndOldConversationsStillDecode() throws {
        var conversation = AskAIConversation(databaseId: "db", databaseTitle: "Wiki")
        let encoder = JSONEncoder()
        let oldData = try encoder.encode(conversation)
        #expect(try JSONDecoder().decode(AskAIConversation.self, from: oldData).workItemResearch == nil)
        conversation.workItemResearch = WorkItemResearchContext(principal: "user", databaseId: "db", itemId: "task", itemEtag: "v1")
        #expect(try JSONDecoder().decode(AskAIConversation.self, from: encoder.encode(conversation)) == conversation)
    }
}


extension AskAIModelTests {
    @Test
    func researchStartsWithoutAnAdditionalConsentStep() async throws {
        let provider = AskAIKnowledgeProviderStub(sources: [])
        provider.usesWorkerAskAI = true
        provider.workerResult = AskAIWorkerResult(kind: "conversation", answer: "Research result", sources: [], trace: nil, insufficient: false)
        let model = AskAIModel(knowledgeProvider: provider, client: AskAICompletionStub(responses: []),
            store: AskAIStoreStub(), historyScope: AskAIHistoryScope(principal: "research-user"))
        await model.load()
        let context = WorkItemResearchContext(principal: "research-user", databaseId: "db_test", itemId: "task", itemEtag: "v1")
        #expect(await model.startWorkItemResearch(context: context, question: "Research"))
        try await waitUntilFinished(model)
        #expect(model.currentConversation?.workItemResearch == context)
        #expect(model.messages.last?.text == "Research result")
    }

    @Test
    func researchWaitsForWorkerEndBeforeCreatingItsLinkedConversation() async throws {
        let provider = AskAIKnowledgeProviderStub(sources: [])
        provider.usesWorkerAskAI = true
        provider.workerResult = AskAIWorkerResult(kind: "conversation", answer: "Research result", sources: [], trace: nil, insufficient: false)
        let model = AskAIModel(knowledgeProvider: provider, client: AskAICompletionStub(responses: []),
            store: AskAIStoreStub(), historyScope: AskAIHistoryScope(principal: "research-user"))
        await model.load()
        let oldID = model.currentConversation?.id
        provider.onEndWorker = {
            #expect(model.currentConversation?.id == oldID)
            #expect(model.currentConversation?.workItemResearch == nil)
            #expect(model.draft.isEmpty)
            #expect(!model.isGenerating)
        }
        let context = WorkItemResearchContext(principal: "research-user", databaseId: "db_test", itemId: "task", itemEtag: "v1")
        #expect(await model.startWorkItemResearch(context: context, question: "Research"))
        #expect(provider.endWorkerCallCount == 1)
        #expect(model.currentConversation?.id != oldID)
        #expect(model.currentConversation?.workItemResearch == context)
        try await waitUntilFinished(model)
        #expect(model.messages.last?.text == "Research result")
    }

    @Test
    func researchRetainsTheOldConversationWhenWorkerEndFails() async throws {
        let provider = AskAIKnowledgeProviderStub(sources: [])
        provider.usesWorkerAskAI = true
        provider.endWorkerError = AskAIKnowledgeProviderStubError.injected
        let model = AskAIModel(knowledgeProvider: provider, client: AskAICompletionStub(responses: []),
            store: AskAIStoreStub(), historyScope: AskAIHistoryScope(principal: "research-user"))
        await model.load()
        let oldID = model.currentConversation?.id
        let context = WorkItemResearchContext(principal: "research-user", databaseId: "db_test", itemId: "task", itemEtag: "v1")
        #expect(!(await model.startWorkItemResearch(context: context, question: "Research")))
        #expect(model.currentConversation?.id == oldID)
        #expect(model.currentConversation?.workItemResearch == nil)
        #expect(model.draft.isEmpty)
        #expect(!model.isGenerating)
        #expect(!model.isSynchronizingWorker)
    }

    @Test
    func researchDoesNotStartWhenTheScreenWithdrawsItsRequestDuringWorkerEnd() async throws {
        let provider = AskAIKnowledgeProviderStub(sources: [])
        provider.usesWorkerAskAI = true
        let model = AskAIModel(knowledgeProvider: provider, client: AskAICompletionStub(responses: []),
            store: AskAIStoreStub(), historyScope: AskAIHistoryScope(principal: "research-user"))
        await model.load()
        let oldID = model.currentConversation?.id
        var allowStart = true
        provider.onEndWorker = { allowStart = false }
        let context = WorkItemResearchContext(principal: "research-user", databaseId: "db_test", itemId: "task", itemEtag: "v1")
        #expect(!(await model.startWorkItemResearch(context: context, question: "Research", shouldStart: { allowStart })))
        #expect(model.currentConversation?.id == oldID)
        #expect(model.currentConversation?.workItemResearch == nil)
        #expect(model.draft.isEmpty)
        #expect(!model.isGenerating)
        #expect(!model.isSynchronizingWorker)
    }

    @Test
    func researchDoesNotStartAfterTheAccountChangesDuringWorkerEnd() async throws {
        let provider = AskAIKnowledgeProviderStub(sources: [])
        provider.usesWorkerAskAI = true
        let model = AskAIModel(knowledgeProvider: provider, client: AskAICompletionStub(responses: []),
            store: AskAIStoreStub(), historyScope: AskAIHistoryScope(principal: "research-user"))
        await model.load()
        provider.onEndWorker = {
            model.changeHistoryScope(to: AskAIHistoryScope(principal: "other-user"), store: AskAIStoreStub())
        }
        let context = WorkItemResearchContext(principal: "research-user", databaseId: "db_test", itemId: "task", itemEtag: "v1")
        #expect(!(await model.startWorkItemResearch(context: context, question: "Research")))
        #expect(model.draft.isEmpty)
        #expect(!model.isGenerating)
        #expect(model.currentConversation?.workItemResearch == nil)
    }
}
