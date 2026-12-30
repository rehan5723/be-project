"""Small typed errors used to keep client and service failures distinct."""


class ServiceRequestError(Exception):
    def __init__(self, status_code: int, code: str, message: str):
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.public_message = message


class ProcessingTimeoutError(ServiceRequestError):
    def __init__(self):
        super().__init__(504, "PROCESSING_TIMEOUT", "The document exceeded the processing time limit.")
