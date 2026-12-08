// The command registry. Later tasks add one entry per command; pages call them by name through dispatch().
// That is the seam for a server later: POST /api/v1/command { name, input } would run the same COMMANDS[name].
import { bootstrapPlatform, changePasscode, recordSignIn, recordSignOut } from "./auth";
import { logFileAccess } from "./access";
import { discardChecklistDraft, editChecklistDraft, importChecklistDraft, publishChecklist } from "./checklist";
import { addFirmDocument, archiveFirmDocument, saveProduct, saveSchemeLink, updateFirmProfile } from "./firm";
import { deactivateTest, saveBatchingLists, saveTest, updateFacilityProfile } from "./facility";
import { addPlatformMember, backupExported, confirmRoleGrant, decideVerification, resetPasscode } from "./platform";
import { registerFacility, registerFirm, resubmitRegistration } from "./registration";
import { addCustomRole, addFacilityMember, grantRole, revokeRole } from "./staff";
import { saveRuleVersion } from "./rule";
import { closeWindow, createWindow, openWindow } from "./windows";
import { approveApplication, createDraft, decideWaiver, deleteDraft, openStage, rejectApplication, requestWaiver, respondToLine, submitApplication, updateDraft } from "./application";
import { raiseRequest, reopenRequest, respondToRequest, waiveRequest, withdrawRequest } from "./requests";
import { requestSlot, reviewMilestone } from "./slots";
import { addProposal, bump, publishWindow, reinstate } from "./allocation";
import { addRecordFiles, createRecord, enterResult, recordVerification, publishPassport, sealRecord, signRecord, withdrawPassport } from "./records";
import type { CommandMap, InputIn, ResultIn } from "./types";

export const COMMANDS = {
  bootstrapPlatform, recordSignIn, recordSignOut, changePasscode,
  addPlatformMember, backupExported, decideVerification, confirmRoleGrant,
  registerFirm, registerFacility, resubmitRegistration,
  logFileAccess,
  addFacilityMember, grantRole, revokeRole, addCustomRole,
  updateFacilityProfile, saveBatchingLists, saveTest, deactivateTest,
  editChecklistDraft, publishChecklist, discardChecklistDraft, importChecklistDraft,
  updateFirmProfile, addFirmDocument, archiveFirmDocument, saveSchemeLink, saveProduct,
  saveRuleVersion, createWindow, openWindow, closeWindow,
  createDraft, updateDraft, deleteDraft, respondToLine, requestWaiver, submitApplication,
  decideWaiver, openStage, approveApplication, rejectApplication,
  raiseRequest, respondToRequest, reopenRequest, waiveRequest, withdrawRequest,
  requestSlot, reviewMilestone, addProposal, bump, reinstate, publishWindow,
  createRecord, addRecordFiles, enterResult, signRecord, sealRecord, recordVerification, publishPassport, withdrawPassport,
  resetPasscode
} as const satisfies CommandMap;

export type CommandName = keyof typeof COMMANDS;
export type InputOf<N extends CommandName> = InputIn<typeof COMMANDS, N>;
export type ResultOf<N extends CommandName> = ResultIn<typeof COMMANDS, N>;

export type { Command, Ctx, CommandMap, AnyCommand } from "./types";
