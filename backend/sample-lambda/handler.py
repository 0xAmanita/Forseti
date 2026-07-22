import json


def main(event, context):
    return {
        "statusCode": 200,
        "body": json.dumps({"message": "Hello World from Initialized AWS CDK Stack!"}),
    }
