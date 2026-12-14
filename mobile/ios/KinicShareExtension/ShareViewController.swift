// Where: mobile/ios/KinicShareExtension/ShareViewController.swift
// What: Share Extension controller for URL capture and explicit database selection.
// Why: Browser shares must show the writable DB target before saving.

import UIKit
import ICNativeClient
import UniformTypeIdentifiers

final class ShareViewController: UIViewController {
    private static let databaseSelectionMessage = "Select where KinicWiki saves this URL."
    private static let sourceAlreadySavedMessage = "This URL is already saved."
    private static let itemQueuedMessage = "The item is stored on this device. Open KinicWiki to share it with the database."

    private enum CaptureMode: Int {
        case wikiIngest
        case workItem
    }

    private let brandImageView = UIImageView(image: UIImage(named: "KinicMark"))
    private let brandLabel = UILabel()
    private let titleLabel = UILabel()
    private let messageLabel = UILabel()
    private let privacyLabel = UILabel()
    private let activityIndicator = UIActivityIndicatorView(style: .medium)
    private let modeControl = UISegmentedControl(items: ["Save to Wiki", "Create item"])
    private let noteField = UITextField()
    private let databaseTableView = UITableView(frame: .zero, style: .plain)
    private let refreshButton = UIButton(type: .system)
    private let saveButton = UIButton(type: .system)
    private let doneButton = UIButton(type: .system)
    private var sharedURL: URL?
    private var sharedMetadata: ShareCaptureMetadata?
    private var databases: [DatabaseSummary] = []
    private var selectedDatabaseId: String?
    private var configuration: AppConfiguration?
    private var session: KinicIdentitySession?
    private var settingsStore: SharedDefaultsStore?
    private var submitter: ShareCaptureSubmitter?
    private var databaseClient: KinicICClient?
    private var sourceLookupTask: Task<Void, Never>?
    private var sourceLookupGeneration = 0
    private var captureMode: CaptureMode = .wikiIngest

    override func viewDidLoad() {
        super.viewDidLoad()
        view.overrideUserInterfaceStyle = .light
        view.backgroundColor = .white
        configureView()
        showProcessing()
        processSharedURL()
    }

    private func configureView() {
        brandImageView.contentMode = .scaleAspectFit
        brandImageView.translatesAutoresizingMaskIntoConstraints = false
        brandImageView.widthAnchor.constraint(equalToConstant: 28).isActive = true
        brandImageView.heightAnchor.constraint(equalToConstant: 28).isActive = true
        brandImageView.accessibilityElementsHidden = true

        brandLabel.text = "KinicWiki"
        brandLabel.font = .preferredFont(forTextStyle: .headline)
        brandLabel.adjustsFontForContentSizeCategory = true
        brandLabel.textColor = .black

        let brandStack = UIStackView(arrangedSubviews: [brandImageView, brandLabel])
        brandStack.axis = .horizontal
        brandStack.alignment = .center
        brandStack.spacing = 8

        titleLabel.font = .preferredFont(forTextStyle: .headline)
        titleLabel.adjustsFontForContentSizeCategory = true
        titleLabel.textColor = .black
        titleLabel.numberOfLines = 0

        messageLabel.font = .preferredFont(forTextStyle: .body)
        messageLabel.adjustsFontForContentSizeCategory = true
        messageLabel.textColor = KinicDesign.uiBodyGray
        messageLabel.numberOfLines = 0

        privacyLabel.text = "Saving sends a source excerpt and candidate Wiki paths and previews to TypeSafe in the United States for relevance ranking, then sends selected context to DeepSeek for page generation. TypeSafe does not use inputs for training or fine-tuning and may retain them as needed."
        privacyLabel.font = .preferredFont(forTextStyle: .footnote)
        privacyLabel.adjustsFontForContentSizeCategory = true
        privacyLabel.textColor = KinicDesign.uiBodyGray
        privacyLabel.numberOfLines = 0
        privacyLabel.accessibilityLabel = "Source processing notice. \(privacyLabel.text ?? "")"

        activityIndicator.color = KinicDesign.uiHotPink
        activityIndicator.hidesWhenStopped = true

        databaseTableView.dataSource = self
        databaseTableView.delegate = self
        databaseTableView.backgroundColor = .white
        databaseTableView.separatorColor = KinicDesign.uiHairlineGray
        databaseTableView.layer.borderColor = KinicDesign.uiHairlineGray.cgColor
        databaseTableView.layer.borderWidth = 1
        databaseTableView.layer.cornerRadius = KinicDesign.radius
        databaseTableView.isHidden = true

        modeControl.selectedSegmentIndex = CaptureMode.wikiIngest.rawValue
        modeControl.addTarget(self, action: #selector(captureModeChanged), for: .valueChanged)
        modeControl.isHidden = true
        modeControl.accessibilityLabel = "Capture type"

        noteField.placeholder = "Add a note (optional)"
        noteField.borderStyle = .roundedRect
        noteField.font = .preferredFont(forTextStyle: .body)
        noteField.returnKeyType = .done
        noteField.isHidden = true
        noteField.accessibilityLabel = "Item note"

        refreshButton.configuration = iconButtonConfiguration(systemName: "arrow.clockwise")
        refreshButton.accessibilityLabel = "Refresh databases"
        refreshButton.addTarget(self, action: #selector(refreshDatabases), for: .touchUpInside)
        refreshButton.isHidden = true

        saveButton.configuration = buttonConfiguration(title: "Save", filled: true)
        saveButton.titleLabel?.font = .preferredFont(forTextStyle: .headline)
        saveButton.titleLabel?.adjustsFontForContentSizeCategory = true
        saveButton.addTarget(self, action: #selector(saveSelectedDatabase), for: .touchUpInside)
        saveButton.isHidden = true
        saveButton.isEnabled = false

        doneButton.configuration = buttonConfiguration(title: "Done", filled: false)
        doneButton.titleLabel?.font = .preferredFont(forTextStyle: .headline)
        doneButton.titleLabel?.adjustsFontForContentSizeCategory = true
        doneButton.addTarget(self, action: #selector(finish), for: .touchUpInside)

        let textStack = UIStackView(arrangedSubviews: [titleLabel, messageLabel])
        textStack.axis = .vertical
        textStack.alignment = .fill
        textStack.spacing = 8

        let actionStack = UIStackView(arrangedSubviews: [activityIndicator, modeControl, noteField, databaseTableView, refreshButton, privacyLabel, saveButton, doneButton])
        actionStack.axis = .vertical
        actionStack.alignment = .fill
        actionStack.spacing = 12

        let stack = UIStackView(arrangedSubviews: [brandStack, textStack, actionStack])
        stack.axis = .vertical
        stack.alignment = .fill
        stack.spacing = 24
        stack.translatesAutoresizingMaskIntoConstraints = false
        let scrollView = UIScrollView()
        scrollView.alwaysBounceVertical = true
        scrollView.keyboardDismissMode = .interactive
        scrollView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(scrollView)
        scrollView.addSubview(stack)

        NSLayoutConstraint.activate([
            scrollView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            scrollView.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
            scrollView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            scrollView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            stack.topAnchor.constraint(equalTo: scrollView.contentLayoutGuide.topAnchor, constant: 20),
            stack.bottomAnchor.constraint(equalTo: scrollView.contentLayoutGuide.bottomAnchor, constant: -20),
            stack.leadingAnchor.constraint(equalTo: view.layoutMarginsGuide.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: view.layoutMarginsGuide.trailingAnchor),
            databaseTableView.heightAnchor.constraint(equalToConstant: 240),
            refreshButton.heightAnchor.constraint(greaterThanOrEqualToConstant: 50),
            modeControl.heightAnchor.constraint(greaterThanOrEqualToConstant: 36),
            noteField.heightAnchor.constraint(greaterThanOrEqualToConstant: 44),
            saveButton.heightAnchor.constraint(greaterThanOrEqualToConstant: 50),
            doneButton.widthAnchor.constraint(equalTo: stack.widthAnchor),
            doneButton.heightAnchor.constraint(greaterThanOrEqualToConstant: 50)
        ])
    }

    private func buttonConfiguration(title: String, filled: Bool) -> UIButton.Configuration {
        var configuration = UIButton.Configuration.plain()
        configuration.title = title
        configuration.baseForegroundColor = filled ? .white : .black
        configuration.contentInsets = NSDirectionalEdgeInsets(top: 14, leading: 18, bottom: 14, trailing: 18)
        configuration.background.backgroundColor = filled ? KinicDesign.uiHotPink : .white
        configuration.background.strokeColor = filled ? KinicDesign.uiHotPink : KinicDesign.uiHairlineGray
        configuration.background.strokeWidth = 1
        configuration.background.cornerRadius = KinicDesign.radius
        return configuration
    }

    private func iconButtonConfiguration(systemName: String) -> UIButton.Configuration {
        var configuration = UIButton.Configuration.plain()
        configuration.image = UIImage(systemName: systemName)
        configuration.baseForegroundColor = .black
        configuration.contentInsets = NSDirectionalEdgeInsets(top: 14, leading: 18, bottom: 14, trailing: 18)
        configuration.background.backgroundColor = .white
        configuration.background.strokeColor = KinicDesign.uiHairlineGray
        configuration.background.strokeWidth = 1
        configuration.background.cornerRadius = KinicDesign.radius
        return configuration
    }

    private func processSharedURL() {
        let providers = extensionContext?.inputItems
            .compactMap { $0 as? NSExtensionItem }
            .flatMap { $0.attachments ?? [] } ?? []
        guard let provider = providers.first(where: { $0.hasItemConformingToTypeIdentifier(UTType.url.identifier) }) else {
            showFailure(ShareExtensionError.missingURL)
            return
        }
        provider.loadItem(forTypeIdentifier: UTType.url.identifier) { [weak self] item, error in
            let sharedURL = shareURL(from: item)
            let loadErrorDescription = error?.localizedDescription
            Task { @MainActor in
                if let loadErrorDescription {
                    self?.showFailure(ShareExtensionError.loadFailed(loadErrorDescription))
                    return
                }
                guard let sharedURL else {
                    self?.showFailure(ShareExtensionError.missingURL)
                    return
                }
                self?.loadMetadataAndPrepareDatabaseSelection(for: sharedURL)
            }
        }
    }

    private func loadMetadataAndPrepareDatabaseSelection(for url: URL) {
        titleLabel.text = "Reading shared link..."
        messageLabel.text = "Checking whether the post includes preview text."
        Task { [weak self] in
            let metadata = await XPostMetadataFetcher().metadata(for: url)
            await MainActor.run {
                self?.prepareDatabaseSelection(for: url, captureMetadata: metadata)
            }
        }
    }

    private func showProcessing() {
        titleLabel.text = "Saving to KinicWiki..."
        messageLabel.text = "Keep this sheet open for a moment."
        activityIndicator.startAnimating()
        setCaptureControlsHidden(true)
        databaseTableView.isHidden = true
        refreshButton.isHidden = true
        saveButton.isHidden = true
        doneButton.isHidden = true
    }

    /// The mode picker and the note field only exist while a destination is being chosen.
    private func setCaptureControlsHidden(_ hidden: Bool) {
        modeControl.isHidden = hidden
        noteField.isHidden = hidden || captureMode != .workItem
        privacyLabel.isHidden = hidden || captureMode == .workItem
    }

    private func prepareDatabaseSelection(for url: URL, captureMetadata: ShareCaptureMetadata?) {
        sharedURL = url
        sharedMetadata = captureMetadata
        let configuration: AppConfiguration
        let activeSettingsStore: SharedDefaultsStore
        let activeSubmitter: ShareCaptureSubmitter
        do {
            configuration = AppConfiguration.liveFromBundle()
            activeSettingsStore = try SharedDefaultsStore(appGroupId: configuration.appGroupId, strict: true)
            activeSubmitter = try ShareCaptureSubmitter.makeLive(configuration: configuration)
        } catch {
            showResult(.failed(message: error.localizedDescription))
            return
        }
        self.configuration = configuration
        settingsStore = activeSettingsStore
        submitter = activeSubmitter
        do {
            databaseClient = try KinicICClient(configuration: configuration)
        } catch {
            submitSharedURL(url, captureMetadata: captureMetadata)
            return
        }

        let restoredSession: KinicIdentitySession?
        do {
            restoredSession = try KinicAuthSessionStore(configuration: configuration).restore()
        } catch {
            submitSharedURL(url, captureMetadata: captureMetadata)
            return
        }
        guard let session = restoredSession else {
            submitSharedURL(url, captureMetadata: captureMetadata)
            return
        }
        self.session = session

        refreshWritableDatabases(
            configuration: configuration,
            session: session,
            settingsStore: activeSettingsStore
        )
    }

    private func refreshWritableDatabases(
        configuration: AppConfiguration,
        session: KinicIdentitySession,
        settingsStore: SharedDefaultsStore
    ) {
        titleLabel.text = "Choose database"
        messageLabel.text = "Loading writable databases..."
        activityIndicator.startAnimating()
        databaseTableView.isHidden = true
        refreshButton.isHidden = true
        saveButton.isHidden = true
        doneButton.isHidden = true

        Task { [weak self] in
            do {
                let client = try KinicICClient(configuration: configuration)
                let databases = try await client.listWritableDatabases(session: session)
                await MainActor.run {
                    settingsStore.writableDatabases = databases
                    self?.showDatabaseSelection(
                        databases,
                        savedDatabaseId: settingsStore.shareDestination(configuration: configuration, principal: session.principal)
                    )
                }
            } catch {
                await MainActor.run {
                    self?.showRefreshFailure(error)
                }
            }
        }
    }

    private func showDatabaseSelection(_ loadedDatabases: [DatabaseSummary], savedDatabaseId: String) {
        refreshButton.accessibilityLabel = "Refresh databases"
        guard !loadedDatabases.isEmpty else {
            databases = []
            selectedDatabaseId = nil
            titleLabel.text = "Choose database"
            messageLabel.text = "No writable databases were found."
            activityIndicator.stopAnimating()
            databaseTableView.reloadData()
            databaseTableView.isHidden = true
            setCaptureControlsHidden(true)
            refreshButton.isHidden = false
            refreshButton.isEnabled = true
            saveButton.isHidden = false
            doneButton.isHidden = false
            updateSaveButton()
            return
        }
        databases = loadedDatabases
        let savedId = savedDatabaseId.trimmingCharacters(in: .whitespacesAndNewlines)
        selectedDatabaseId = databases.contains(where: { $0.databaseId == savedId }) ? savedId : nil
        titleLabel.text = "Choose database"
        messageLabel.text = Self.databaseSelectionMessage
        activityIndicator.stopAnimating()
        databaseTableView.reloadData()
        if let selectedIndex = databases.firstIndex(where: { $0.databaseId == selectedDatabaseId }) {
            databaseTableView.selectRow(
                at: IndexPath(row: selectedIndex, section: 0),
                animated: false,
                scrollPosition: .middle
            )
        }
        databaseTableView.isHidden = false
        setCaptureControlsHidden(false)
        refreshButton.isHidden = false
        refreshButton.isEnabled = true
        saveButton.isHidden = false
        doneButton.isHidden = false
        updateSaveButton()
        updateSourceAvailabilityMessage()
    }

    private func submitSharedURL(
        _ url: URL?,
        databaseIdOverride: String? = nil,
        captureMetadata: ShareCaptureMetadata? = nil
    ) {
        guard let url else {
            showFailure(ShareExtensionError.missingURL)
            return
        }
        let activeSubmitter: ShareCaptureSubmitter
        if let submitter {
            activeSubmitter = submitter
        } else {
            do {
                activeSubmitter = try ShareCaptureSubmitter.makeLive(configuration: AppConfiguration.liveFromBundle())
            } catch {
                showResult(.failed(message: error.localizedDescription))
                return
            }
        }
        Task { [weak self] in
            let result = await activeSubmitter.submitSharedURL(
                url,
                databaseIdOverride: databaseIdOverride,
                captureMetadata: captureMetadata
            )
            await MainActor.run {
                self?.showResult(result)
            }
        }
    }

    private func updateSaveButton() {
        let title = captureMode == .workItem ? "Create item" : "Save"
        guard selectedDatabaseId != nil else {
            saveButton.isEnabled = false
            saveButton.configuration?.title = title
            return
        }
        saveButton.isEnabled = true
        saveButton.configuration?.title = title
    }

    private func updateSourceAvailabilityMessage() {
        cancelSourceLookup()
        messageLabel.text = Self.databaseSelectionMessage
        guard let databaseId = selectedDatabaseId,
              let url = sharedURL,
              let session,
              let databaseClient else {
            return
        }
        let generation = sourceLookupGeneration
        sourceLookupTask = Task { [weak self] in
            do {
                let exists = try await databaseClient.sourceURLExists(
                    databaseId: databaseId,
                    url: url,
                    session: session
                )
                guard !Task.isCancelled,
                      let self,
                      self.sourceLookupGeneration == generation,
                      self.selectedDatabaseId == databaseId else {
                    return
                }
                self.messageLabel.text = exists
                    ? Self.sourceAlreadySavedMessage
                    : Self.databaseSelectionMessage
            } catch {
                guard !Task.isCancelled,
                      let self,
                      self.sourceLookupGeneration == generation,
                      self.selectedDatabaseId == databaseId else {
                    return
                }
                self.messageLabel.text = Self.databaseSelectionMessage
            }
        }
    }

    private func cancelSourceLookup() {
        sourceLookupGeneration += 1
        sourceLookupTask?.cancel()
        sourceLookupTask = nil
    }

    private func showResult(_ result: ShareCaptureResult) {
        cancelSourceLookup()
        activityIndicator.stopAnimating()
        databaseTableView.isHidden = true
        setCaptureControlsHidden(true)
        refreshButton.isHidden = true
        saveButton.isHidden = true
        doneButton.isHidden = false
        titleLabel.text = result.shareExtensionTitleText
        messageLabel.text = result.shareExtensionMessageText
    }

    private func showFailure(_ error: Error) {
        cancelSourceLookup()
        activityIndicator.stopAnimating()
        databaseTableView.isHidden = true
        setCaptureControlsHidden(true)
        refreshButton.isHidden = true
        saveButton.isHidden = true
        titleLabel.text = "Could not complete capture"
        messageLabel.text = error.localizedDescription
        doneButton.isHidden = false
    }

    @objc private func captureModeChanged() {
        captureMode = CaptureMode(rawValue: modeControl.selectedSegmentIndex) ?? .wikiIngest
        noteField.isHidden = captureMode != .workItem
        privacyLabel.isHidden = captureMode == .workItem
        updateSaveButton()
    }

    @objc private func saveSelectedDatabase() {
        guard let selectedDatabaseId else {
            return
        }
        if let configuration, let session {
            settingsStore?.setShareDestination(selectedDatabaseId, configuration: configuration, principal: session.principal)
        }
        cancelSourceLookup()
        let databaseTitle = databases.first { $0.databaseId == selectedDatabaseId }?.shareSelectionTitleText ?? "Untitled database"
        guard captureMode == .wikiIngest else {
            queueWorkItem(databaseId: selectedDatabaseId, databaseTitle: databaseTitle)
            return
        }
        titleLabel.text = "Saving to KinicWiki..."
        messageLabel.text = "Saving to \(databaseTitle)."
        activityIndicator.startAnimating()
        databaseTableView.isHidden = true
        setCaptureControlsHidden(true)
        refreshButton.isHidden = true
        saveButton.isHidden = true
        doneButton.isHidden = true
        submitSharedURL(sharedURL, databaseIdOverride: selectedDatabaseId, captureMetadata: sharedMetadata)
    }

    /// The extension never writes the work item contract itself: it leaves the item in the
    /// App Group queue so the app stays the only writer of the VFS documents.
    private func queueWorkItem(databaseId: String, databaseTitle: String) {
        titleLabel.text = "Saving item..."
        messageLabel.text = "Saving to \(databaseTitle)."
        activityIndicator.startAnimating()
        databaseTableView.isHidden = true
        setCaptureControlsHidden(true)
        refreshButton.isHidden = true
        saveButton.isHidden = true
        doneButton.isHidden = true

        guard let url = sharedURL, let configuration, let session else {
            showFailure(ShareExtensionError.itemUnavailable)
            return
        }
        let itemTitle = PendingWorkItemCapture.derivedTitle(url: url, metadataTitle: sharedMetadata?.title)
        let capture = PendingWorkItemCapture(
            version: PendingWorkItemCapture.currentVersion,
            captureId: UUID().uuidString.lowercased(),
            principal: session.principal,
            databaseId: databaseId,
            title: itemTitle,
            body: PendingWorkItemCapture.sharedBody(url: url.absoluteString, note: noteField.text),
            source: WorkItemSource(kind: .share, url: url.absoluteString, path: nil, label: itemTitle),
            createdAt: Int64(Date().timeIntervalSince1970 * 1000)
        )
        do {
            let queue = try PendingWorkItemCaptureQueue(strictAppGroupId: configuration.appGroupId)
            try queue.enqueue(capture)
            showResult(.queued(reason: Self.itemQueuedMessage))
        } catch {
            showFailure(error)
        }
    }

    @objc private func refreshDatabases() {
        guard let configuration, let session, let settingsStore else {
            showResult(.failed(message: "KinicWiki session is not available."))
            return
        }
        cancelSourceLookup()
        refreshButton.isEnabled = false
        saveButton.isEnabled = false
        refreshWritableDatabases(
            configuration: configuration,
            session: session,
            settingsStore: settingsStore
        )
    }

    private func showRefreshFailure(_ error: Error) {
        activityIndicator.stopAnimating()
        let hasDatabases = !databases.isEmpty
        titleLabel.text = hasDatabases ? "Choose database" : "Could not load databases"
        messageLabel.text = "\(error.localizedDescription) Try again to load your writable databases."
        databaseTableView.isHidden = !hasDatabases
        setCaptureControlsHidden(!hasDatabases)
        refreshButton.isHidden = false
        refreshButton.isEnabled = true
        refreshButton.accessibilityLabel = "Try again"
        saveButton.isHidden = !hasDatabases
        doneButton.isHidden = false
        updateSaveButton()
    }

    @objc private func finish() {
        cancelSourceLookup()
        extensionContext?.completeRequest(returningItems: nil)
    }
}

extension ShareViewController: UITableViewDataSource, UITableViewDelegate {
    func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        databases.count
    }

    func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let database = databases[indexPath.row]
        let cell = UITableViewCell(style: .subtitle, reuseIdentifier: nil)
        cell.textLabel?.font = .preferredFont(forTextStyle: .headline)
        cell.textLabel?.text = database.shareSelectionTitleText
        cell.detailTextLabel?.font = .preferredFont(forTextStyle: .footnote)
        cell.detailTextLabel?.textColor = KinicDesign.uiBodyGray
        cell.detailTextLabel?.numberOfLines = 2
        cell.detailTextLabel?.text = database.shareSelectionDetailText
        cell.tintColor = KinicDesign.uiHotPink
        cell.imageView?.image = database.databaseId == selectedDatabaseId
            ? UIImage(systemName: "checkmark.circle.fill")
            : UIImage(systemName: "circle")
        cell.imageView?.tintColor = KinicDesign.uiHotPink
        return cell
    }

    func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        selectedDatabaseId = databases[indexPath.row].databaseId
        tableView.deselectRow(at: indexPath, animated: true)
        tableView.reloadData()
        updateSaveButton()
        updateSourceAvailabilityMessage()
    }
}

private func shareURL(from item: NSSecureCoding?) -> URL? {
    if let url = item as? URL {
        return url
    }
    if let nsURL = item as? NSURL {
        return nsURL as URL
    }
    if let text = item as? String {
        return URL(string: text)
    }
    return nil
}

private enum ShareExtensionError: LocalizedError {
    case missingURL
    case loadFailed(String)
    case itemUnavailable

    var errorDescription: String? {
        switch self {
        case .missingURL:
            return "No share URL was provided by this browser."
        case let .loadFailed(message):
            return message
        case .itemUnavailable:
            return "The shared link or the KinicWiki session is no longer available."
        }
    }
}
