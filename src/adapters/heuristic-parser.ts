import {
  parseForwardedOrderText,
  type OrderParserPort,
} from "../domain/parser-contract";

export const heuristicParser: OrderParserPort = {
  parse(text: string) {
    return parseForwardedOrderText(text);
  },
};
