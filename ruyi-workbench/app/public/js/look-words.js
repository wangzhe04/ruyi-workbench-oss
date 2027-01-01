'use strict';

// Words of the new look that stand for one thing each. 文件夹 / folder: the place on the disk a thread works in; the texts of the old look also say 工作区 / workspace for it, and for
// the panel on the right, which is the side panel here. 停下: what the button does that ends a round; its hints and the sentences that send somebody to it say the same word.
// Each line: a text of today -> the one that stands in its place (js/look.js gives them to i18n setWording).
export const FOLDERS = Object.freeze({
  'workspaceGroup.title': 'look.folder.workspaceGroupTitle', 'memory.proposal.unavailable': 'look.folder.memoryProposalUnavailable',
  'onboarding.wizard.workspace.homeRemoved': 'look.folder.onboardingWizardWorkspaceHomeRemoved', 'session.bulkCleanup.purgeHint': 'look.folder.sessionBulkCleanupPurgeHint',
  'session.threadBatch.empty': 'look.folder.sessionThreadBatchEmpty', 'settings.workspacePerm.title': 'look.folder.workspacePermTitle', 'settings.workspacePerm.add': 'look.folder.workspacePermAdd',
  'settings.workspacePerm.allowOutside': 'look.folder.workspacePermAllowOutside', 'settings.workspacePerm.empty': 'look.folder.workspacePermEmpty',
  'settings.workspacePerm.pathRequired': 'look.folder.workspacePermPathRequired', 'settings.fold.workspace': 'look.folder.foldWorkspace', 'media.unavailable': 'look.folder.mediaUnavailable',
  'workspace.favorites': 'look.folder.workspaceFavorites', 'workspace.favorites.empty': 'look.folder.workspaceFavoritesEmpty', 'workspace.favorites.hint': 'look.folder.workspaceFavoritesHint',
  'workspace.favorites.promote': 'look.folder.workspaceFavoritesPromote', 'workspace.switch.sessionOnly': 'look.folder.workspaceSwitchSessionOnly', 'workspace.setDefault': 'look.folder.workspaceSetDefault',
  'role.saveToLocal': 'look.folder.roleSaveToLocal', 'stewardShell.drawer.workspace': 'look.folder.drawerWorkspace', 'settings.steward.schedule.fullAutoAct': 'look.folder.stewardScheduleFullAutoAct',
  'settings.steward.workspaceParallel': 'look.folder.stewardWorkspaceParallel', 'stewardShell.chat.errFolder': 'look.folder.chatErrFolder', 'autonomy.form.pathGlob': 'look.folder.autonomyFormPathGlob',
  'mcpConsumer.help': 'look.folder.mcpConsumerHelp', 'mcpConsumer.workspace': 'look.folder.mcpConsumerWorkspace', 'mcpConsumer.required': 'look.folder.mcpConsumerRequired',
  'relay.error.target_changed': 'look.folder.relayErrorTargetChanged', 'error.code.workspaceNotAllowed': 'look.folder.workspaceNotAllowed', 'stewardShell.chat.errReadOff': 'look.folder.chatErrReadOff',
  'stewardShell.chat.errManyFiles': 'look.folder.chatErrManyFiles', 'turn.folderGroupChanged': 'look.folder.turnFolderGroupChanged', 'error.code.secondFolderReadOff': 'look.folder.secondFolderReadOff',
  'file.tree.rootUnset': 'look.folder.fileTreeRootUnset', 'settings.defaultWorkspace': 'look.folder.defaultWorkspace', 'skills.unavailableReason': 'look.folder.skillsUnavailableReason',
  'tool.workspaceFolder': 'look.folder.toolWorkspaceFolder', 'workspace.chooseTitle': 'look.folder.workspaceChooseTitle', 'workspace.select': 'look.folder.workspaceSelect',
  'workspace.switch.failed': 'look.folder.workspaceSwitchFailed', 'workspace.switch.success': 'look.folder.workspaceSwitchSuccess', 'workspace.switchTitle': 'look.folder.workspaceSwitchTitle',
  'workspace.switchConfirmQuestion': 'look.folder.workspaceSwitchConfirmQuestion', 'error.code.fileNotInWorkspace': 'look.folder.fileNotInWorkspace',
  'error.code.projectCwdNotDirectory': 'look.folder.projectCwdNotDirectory', 'error.code.sessionImportCwdNotAllowed': 'look.folder.sessionImportCwdNotAllowed',
  'error.code.threadBatchSourceUnavailable': 'look.folder.threadBatchSourceUnavailable', 'error.code.workspaceGroupInvalid': 'look.folder.workspaceGroupInvalid',
  'onboarding.description': 'look.folder.onboardingDescription', 'tool.workspace': 'look.folder.toolWorkspace', 'tool.closePanel': 'look.folder.toolClosePanel', 'tool.workspaceViews': 'look.folder.toolWorkspaceViews',
});
export const STOPS = Object.freeze({
  'common.stop': 'look.stops.commonStop', 'stewardShell.drawer.stop': 'look.stops.drawerStop', 'stewardShell.board.stop': 'look.stops.boardStop', 'stewardShell.acts.name.stop': 'look.stops.actsNameStop',
  'workflow.stop': 'look.stops.workflowStop', 'bgTray.action.stop': 'look.stops.bgTrayActionStop', 'bgTray.stop.ok': 'look.stops.bgTrayStopOk', 'mission.stop.title': 'look.stops.missionStopTitle',
  'palette.stopCurrentTurn': 'look.stops.paletteStopCurrentTurn', 'chat.retryWaitTurn': 'look.stops.chatRetryWaitTurn', 'chat.stopTooLate': 'look.stops.chatStopTooLate',
  'permission.consent.active': 'look.stops.permissionConsentActive', 'toast.rewindStopTurn': 'look.stops.toastRewindStopTurn', 'toast.turnStopped': 'look.stops.toastTurnStopped',
  'turnActivity.notice.cliRightsKept': 'look.stops.turnActivityNoticeCliRightsKept', 'chat.escAgain': 'look.stops.chatEscAgain', 'chat.escWaiting': 'look.stops.chatEscWaiting',
  'stewardShell.board.pauseAllDone': 'look.stops.boardPauseAllDone', 'error.code.threadTurnRunning': 'look.stops.threadTurnRunning', 'error.code.agentRunStillRunning': 'look.stops.agentRunStillRunning',
  'error.code.agentRunDeleteRunning': 'look.stops.agentRunDeleteRunning', 'error.code.threadPageGone': 'look.stops.threadPageGone',
});
