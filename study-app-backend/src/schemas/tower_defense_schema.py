"""Request / response shapes for /tower-defense (spec: todo-tower-defense.md, section 0)."""
from datetime import datetime
from typing import Annotated, Literal, Optional

from pydantic import BaseModel, Field, model_validator

from src.schemas.pattern_trails_schema import PTRewardsOut

_MAX_WAVES = 1000
_MAX_CARDS = 20000

# ── Catalog ───────────────────────────────────────────────────────────────────


class TDTowerOut(BaseModel):
    key: str
    name: str
    unlock_wave: int


class TDBoardOut(BaseModel):
    key: str
    name: str
    unlock_wave: int
    unlocked: bool
    best_wave: int
    towers_unlocked: list[str]


class TDEffectOut(BaseModel):
    type: str
    value: float
    towers: list[str] = Field(default_factory=list)


class TDCosmeticOut(BaseModel):
    key: str
    name: str
    slot: str
    sprite: str
    description: str
    effect: TDEffectOut
    goal: str
    progress: int
    need: int
    unlocked: bool


class TDPins(BaseModel):
    head: list[int] = Field(..., min_length=2, max_length=2)
    neck: list[int] = Field(..., min_length=2, max_length=2)
    paw: list[int] = Field(..., min_length=2, max_length=2)


class TDCharacterOut(BaseModel):
    id: int
    name: str
    pixels: list[str]
    pins: TDPins
    updated_at: datetime


class TDEquipped(BaseModel):
    head: Optional[str] = None
    neck: Optional[str] = None
    paw: Optional[str] = None


class TDLevelOut(BaseModel):
    level: int
    xp: int
    level_start_xp: int
    next_level_xp: int


class TDStatsOut(BaseModel):
    total_right: int
    bosses_beaten: int
    best_streak: int
    best_clean_streak: int
    decks_reviewed: int
    best_wave: int


class TDProfileOut(BaseModel):
    level: TDLevelOut
    xp_today: int
    xp_cap: int
    stats: TDStatsOut
    boards: list[TDBoardOut]
    towers: list[TDTowerOut]
    cosmetics: list[TDCosmeticOut]
    equipped: TDEquipped
    characters: list[TDCharacterOut]
    character_id: Optional[int] = None  # null = Kojo
    max_characters: int


# ── Runs ──────────────────────────────────────────────────────────────────────


class TDRunCreate(BaseModel):
    """What the browser saw. The server derives boss waves, accuracy and XP itself."""

    client_run_id: str = Field(..., min_length=8, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    board: str = Field(..., max_length=20)
    result: Literal["lost", "stopped"]
    reviewed: bool
    waves_cleared: int = Field(..., ge=0, le=_MAX_WAVES)
    review_waves: int = Field(..., ge=0, le=_MAX_WAVES)
    cards_answered: int = Field(..., ge=0, le=_MAX_CARDS)
    right: int = Field(..., ge=0, le=_MAX_CARDS)
    best_streak: int = Field(..., ge=0, le=_MAX_CARDS)
    clean_streak: int = Field(..., ge=0, le=_MAX_WAVES)
    score: int = Field(..., ge=0, le=1_000_000_000)
    duration_ms: int = Field(..., ge=0, le=24 * 60 * 60 * 1000)
    missed_card_ids: list[int] = Field(default_factory=list, max_length=_MAX_CARDS)

    @model_validator(mode="after")
    def _consistent(self) -> "TDRunCreate":
        if self.right > self.cards_answered:
            raise ValueError("right cannot exceed cards_answered")
        if self.best_streak > self.right:
            raise ValueError("best_streak cannot exceed right")
        if self.clean_streak > self.waves_cleared:
            raise ValueError("clean_streak cannot exceed waves_cleared")
        return self


class TDRunOut(BaseModel):
    id: int
    board: str
    result: str
    reviewed: bool
    waves_cleared: int
    cards_answered: int
    right: int
    accuracy: float
    best_streak: int
    score: int
    duration_ms: int
    missed_card_ids: list[int]
    xp: int
    created_at: datetime


class TDTowerUnlockOut(BaseModel):
    board: str
    tower: str


class TDRunSaved(BaseModel):
    run: TDRunOut
    duplicate: bool = False  # the same client_run_id was already saved; nothing paid again
    rewards: PTRewardsOut  # Pattern Trails XP / level / PT unlocks
    xp_today: int
    xp_cap: int
    new_best: bool
    best_wave: int  # on this board, over every folder
    new_boards: list[str] = Field(default_factory=list)
    new_towers: list[TDTowerUnlockOut] = Field(default_factory=list)
    new_cosmetics: list[str] = Field(default_factory=list)


class TDFolderSummary(BaseModel):
    """Best results in one folder, for the setup screen."""

    best_wave: dict[str, int]  # board -> best wave in this folder
    best_score: int
    runs: list[TDRunOut]


# ── Wardrobe and characters ───────────────────────────────────────────────────


class TDCharacterSelect(BaseModel):
    character_id: Optional[int] = None  # null = Kojo


class TDCharacterIn(BaseModel):
    name: str = Field(..., max_length=60)
    pixels: list[Annotated[str, Field(max_length=40)]] = Field(..., max_length=40)
    pins: TDPins
