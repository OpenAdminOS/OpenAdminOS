export function formatOfficeError(message: string | undefined) {
  return message
    ?.replace(
      "The provider or assigned workflows changed: changed workflows:",
      "The provider or assigned agents changed: changed agents:",
    )
    .replace(
      "The provider or assigned workflows changed:",
      "The provider or assigned agents changed:",
    )
    .replace(
      "The assigned provider or workflows changed. Review and save the teammate before asking.",
      "The assigned provider or agents changed. Review and save the teammate before asking.",
    )
    .replace(
      "The assigned provider or workflow changed. Stop and review this assignment before preparing a new proposal.",
      "The assigned provider or agent changed. Stop and review this assignment before preparing a new proposal.",
    );
}
