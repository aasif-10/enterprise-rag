from langchain_groq import ChatGroq

from app.core.settings import get_settings


def init_llm() -> ChatGroq:
    """
    Initialize and return the Groq chat language model.

    :return: Configured ChatGroq instance.
    """
    settings = get_settings()
    return ChatGroq(
        model=settings.groq_model,
        temperature=0.2,
        max_tokens=1024,
        request_timeout=30.0,
        max_retries=2,
        groq_api_key=settings.groq_api_key,
        streaming=True,
    )
