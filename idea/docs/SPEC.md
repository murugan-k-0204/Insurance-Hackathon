## Detail requirements
The Agentic Channel Adapter will have following three key components and the detail requirements for each components will be shown below. 
Name of the Application 'BaNCS Distribution Channel Adapter - Workbench'
Give a tagline - Launch your product through channels

### Agentic Integration Adapter Workbench
- It has fask application to use the AI Agents - Specs Creator, Mapper, Adapter Agent, Tester Agent and Deployment Agent.
- There will be an Specs Agent creating product rule JSON from the PDF. The user should upload the PDF and get the product rule JSON. There should be a product dropdown containing following products - ULIP, TERM, Retirement.  This should have an agent which use PymuPDF or similar library to extract PDF content and create a common canonical JSON for different types of products (Say, TERM, ULIP etc.) and display the cannonial product specific JSON.
- get the API specs (Input payload and response) from the distribution Channel with conscent. Map the Product rule to API Specs. Show the mapping visuals. When the mapping in created use the Graph embedding (alternatively vector embedding). Need to use LLM if needed. Use the LLM which is opensource and connect online one through URL. Create config the connection details in config folder.
- Coding & Testing Agent - Create a adapter coding agent which creates the mapping. Initially we will create a quote and new business adapter. It should have a simulator to test the interface and deploy. In the interface, say the quote should take the payload from the API specs and generate the output. If the PAS (Policy Administration system) quotes API is not available, provide me a simulation result. Provide a confidence score of integration. At present, there should be two options - Simulation and BaNCS PAS. 
- Pen Testing Agent - A pen testing agent will work on the generated Adapter code and identify the vulnerabilities in the code. If there are vulnerabilities with criticality 'Critical', 'Major' in the generated code. the Adapter agent should create a patch on the generated code and retest the code. Pen Testing Agent output should create a feedback loop to the adapter agent.
- Deployment - Deploy the Coding agent as a fast API application and provide an API testing
### Channel Integration Launcher
- The deployment agent of the 'Agentic Integration Adapter Workbench' should launch it. Here the Integration company should test the product to be launched. It should be tested here. There should be an intuitive UI to test the API for the distribution channels.
- Dashboard - There should be testing dashboard which shows the test result (Details one). There should another two parts in the dashboard - Listing of the disbution channels APIs which are live (green) or not live (red). The second part is the product level summary - Which products Like TERM, ULIP, Retirement are integrated and which channels are integrated (like Policybazar, Bancainsurance, D2C, Acko etc. )
- In the Launcher Dashboard show that no agent overwrite any product rules and guideline.

## General technical guideline:
1. Install all opensource software, Python, Database (Postgresql) python libraries as needed by you. Create the list of the libraries in the requirements.txt
2. Use the LLM gemini 4 carbon model and claude opus 5.5  as needed. Create connection string in the config folder. Use other configurations.
3. there is alredy codebase we need to use that.
4. Update the readme.md with necessary command to run the application.

