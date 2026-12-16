"""ORM models for the Study App backend."""
from src.models.account_safety import AccountTombstone, ContentFlag
from src.models.base import Base
from src.models.conversation_file import ConversationFile
from src.models.flashcard import Flashcard, FlashcardAttempt
from src.models.folder import Folder
from src.models.folder_file import FolderFile
from src.models.frq_answer import FRQAnswer
from src.models.job_description import UserJobDescription
from src.models.kojo_action_card import KojoActionCard
from src.models.kojo_conversation import KojoConversation
from src.models.kojo_message import KojoMessage
from src.models.lc_sync import (
    LCActivityDate,
    LCSolveEvent,
    LCBankProblem,
    LCCodeWorkspace,
    LCCustomProblem,
    LCDrillSchedule,
    LCPrepBank,
    LCProblemNote,
    LCProgress,
    LCSolutionArticle,
    LCWalkthroughAudio,
    LCLecture,
    LCLectureAudio,
    LCLectureRequest,
    LCStreakChallenge,
    LCStruggleEvent,
    LCSubmission,
)
from src.models.learning_module import LearningModule, LearningTrack
from src.models.llm_token_usage import LLMTokenUsage
from src.models.mcp_oauth import McpOAuthClient, McpOAuthRequest, McpOAuthToken
from src.models.mcq_option import MCQOption
from src.models.mock_interview import MockInterviewSession
from src.models.note import Note
from src.models.pattern_trail import (
    PTFight,
    PTFightRound,
    PTGateAnswer,
    PTGateAttempt,
    PTGateItem,
    PTInventory,
    PTPathProblem,
    PTPlayer,
    PTRedo,
    PTStep,
    PTSubtopic,
    PTTopic,
    PTUnlock,
    PTUserLesson,
    PTUserPool,
    PTUserStep,
    PTXPEvent,
)
from src.models.question import Question
from src.models.question_group import QuestionGroup
from src.models.quota_charge import QuotaCharge
from src.models.slash_command import SlashCommand
from src.models.study_plan import StudyPlan, StudyPlanItem
from src.models.survey_response import SurveyResponse
from src.models.system_design import SDConceptProgress, SDCustomTopic, SDDesignAttempt, SDFlag, SDQuizAttempt, SDSubmission
from src.models.test import Test
from src.models.tower_defense import TDBoardProgress, TDCharacter, TDPlayer, TDRun, TDUnlock
from src.models.narration_clip import NarrationClip
from src.models.usage_event import UsageEvent
from src.models.user import User
from src.models.user_answer import UserAnswer
from src.models.user_attempt import UserAttempt
from src.models.user_memory import UserMemory

__all__ = [
    "AccountTombstone",
    "ContentFlag",
    "Base",
    "ConversationFile",
    "Flashcard",
    "FlashcardAttempt",
    "Folder",
    "FolderFile",
    "FRQAnswer",
    "KojoActionCard",
    "KojoConversation",
    "KojoMessage",
    "LCActivityDate",
    "LCSolveEvent",
    "LCBankProblem",
    "LCCodeWorkspace",
    "LCCustomProblem",
    "LCDrillSchedule",
    "LCPrepBank",
    "LCProblemNote",
    "LCProgress",
    "LCSolutionArticle",
    "LCWalkthroughAudio",
    "LCLecture",
    "LCLectureAudio",
    "LCLectureRequest",
    "LCStreakChallenge",
    "LCStruggleEvent",
    "LCSubmission",
    "LearningModule",
    "LearningTrack",
    "LLMTokenUsage",
    "McpOAuthClient",
    "McpOAuthRequest",
    "McpOAuthToken",
    "MCQOption",
    "MockInterviewSession",
    "SDConceptProgress",
    "SDCustomTopic",
    "SDDesignAttempt",
    "SDFlag",
    "SDQuizAttempt",
    "SDSubmission",
    "Note",
    "PTGateAnswer",
    "PTGateAttempt",
    "PTGateItem",
    "PTRedo",
    "PTStep",
    "PTSubtopic",
    "PTTopic",
    "PTUserLesson",
    "PTUserStep",
    "PTFight",
    "PTFightRound",
    "PTInventory",
    "PTPathProblem",
    "PTPlayer",
    "PTUnlock",
    "PTUserPool",
    "PTXPEvent",
    "Question",
    "QuestionGroup",
    "QuotaCharge",
    "SlashCommand",
    "StudyPlan",
    "StudyPlanItem",
    "SurveyResponse",
    "Test",
    "UsageEvent",
    "User",
    "UserAnswer",
    "UserAttempt",
    "UserJobDescription",
    "UserMemory",
    "TDBoardProgress",
    "TDCharacter",
    "TDPlayer",
    "TDRun",
    "TDUnlock",
]
