from pydantic import BaseModel


class AiCodingTaskFile(BaseModel):
    name: str
    content: str


class AiCodingTaskResponse(BaseModel):
    id: str
    title: str
    brief: str
    files: list[AiCodingTaskFile]
