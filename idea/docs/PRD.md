# Product Requirement Document

## Problem 
The purpose of this project create an AI agentic solution for integration insurance distribution channels. Insurance comanies needs to sell insurance procuts using multiple channels. Now, the insurance company's product specs can be different from the API specs of distribution channels. There can be differences among channels in showing the UI journey for the channel users. This normally creates significant friction between the insurance company and the channels during product release.

# Outcome
- Completely automated AI agent based distribution channel integrating with policy administration system (PAS)
- Agentic System works on four steps - SPECS (extract product rules from product specification PDF), mapping (create mapping of product rules to API specs), Adapter (The code agent generating adapters), Tester (Testing app), Deploy (Deployment agent the adapter application which gets response from PAS)
- The complete process should be automated without any human intervension