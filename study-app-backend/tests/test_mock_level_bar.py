from src.routes.mock_interview import _LEVEL_CONFIG
from src.services.mcp_interview_tools import CreateMockArgs, SYSDESIGN_LEVELS
from src.services.sd_design_service import _LEVEL_GUIDE


def test_intern_is_held_to_the_new_grad_bar():
    assert _LEVEL_CONFIG["intern"]["coding_difficulty"] == "Medium"
    assert "complexity analysis" in _LEVEL_CONFIG["intern"]["rigor"]
    assert "scale" in _LEVEL_GUIDE["intern"]


def test_junior_bar_moves_up():
    assert _LEVEL_CONFIG["junior"]["coding_difficulty"] == "Medium/Hard"


def test_every_level_gets_system_design():
    assert set(SYSDESIGN_LEVELS) == {"intern", "junior", "mid", "senior"}
